// Capture de la fenêtre de NØDE CAD pour le pont VR (ScreenCaptureKit, macOS 14 ou plus).
//
// Le pont compile ce fichier tout seul (swiftc) et le lance. Il écrit sur sa sortie une suite
// d'images JPEG, une à chaque fois que la fenêtre change (rien quand elle ne bouge pas) :
//   « NVRF » (4 octets), longueur L (entier 32 bits petit-boutiste), L octets d'en-tête JSON,
//   longueur J (entier 32 bits), J octets JPEG.
// En-tête : {"n": numéro, "l": largeur px, "h": hauteur px, "lp": largeur en points, "hp": hauteur en points}
//
// La première image est entière. Ensuite, seuls les rectangles qui ont changé sont envoyés (un
// menu qui s'ouvre, un champ qu'on remplit, la vue 3D qui tourne) : l'en-tête porte alors en
// plus "x", "y" (le coin haut gauche du morceau dans l'image entière, en px) et "L", "H" (la
// taille de l'image entière) ; "l" et "h" sont la taille du morceau. Deux changements éloignés
// (le ruban en haut, l'historique en bas) font deux morceaux. Quand plus de 60 % de l'image a
// changé, elle repart entière. Une ligne « E » sur l'entrée redemande une image entière.
// « --journal » écrit sur la sortie d'erreur ce qui part à chaque image.
//
//   capture-fenetre --pid N [--echelle 1.5] [--ips 15] [--qualite 0.8] [--journal]
//   --ips : images entières par seconde au plus ; les petits morceaux passent deux fois plus vite.
//   capture-fenetre --verifier      dit si la capture d'écran est permise (sans rien demander)
//
// Codes de sortie : 2 options, 3 capture refusée (autorisation macOS), 4 fenêtre introuvable,
// 5 flux arrêté (fenêtre fermée).
//
// macOS demande l'autorisation « Enregistrement de l'écran » pour l'appli qui lance le pont
// (Terminal par exemple) : Réglages Système > Confidentialité et sécurité.
//
// NØDE CAD ne redessine pas une fenêtre cachée (réduite, sur un autre bureau, ou entièrement
// recouverte par une autre appli) : l'image envoyée au casque resterait figée. Chaque seconde,
// on regarde donc si la fenêtre est visible. Si elle ne l'est pas, on écrit « ETAT cachee » sur
// la sortie d'erreur et on remet NØDE CAD au premier plan (toutes les six secondes tant qu'elle
// reste cachée) ; quand elle revient, « ETAT visible ». macOS n'accepte cette remise au premier
// plan que pour une appli installée (un .app) ; pour un programme lancé à la main, le pont
// prévient et c'est à l'utilisateur de montrer la fenêtre.

import AppKit
import CoreGraphics
import CoreImage
import CoreMedia
import Foundation
import ScreenCaptureKit

struct Options {
    var pid: pid_t = 0
    var echelle: Double = 1.5
    var ips: Int32 = 15
    var qualite: Double = 0.8
    var journal = false
}

func erreur(_ texte: String, _ code: Int32) -> Never {
    FileHandle.standardError.write(Data((texte + "\n").utf8))
    exit(code)
}

func lireOptions() -> Options {
    var o = Options()
    var args = CommandLine.arguments.dropFirst().makeIterator()
    while let a = args.next() {
        switch a {
        case "--verifier":
            print(CGPreflightScreenCaptureAccess() ? "permise" : "refusee")
            exit(0)
        case "--pid": o.pid = pid_t(args.next() ?? "") ?? 0
        case "--echelle": o.echelle = Double(args.next() ?? "") ?? o.echelle
        case "--ips": o.ips = Int32(args.next() ?? "") ?? o.ips
        case "--qualite": o.qualite = Double(args.next() ?? "") ?? o.qualite
        case "--journal": o.journal = true
        default: erreur("option inconnue : \(a)", 2)
        }
    }
    if o.pid <= 0 { erreur("--pid manquant", 2) }
    o.echelle = min(3, max(0.5, o.echelle))
    o.ips = min(60, max(1, o.ips))
    o.qualite = min(1, max(0.3, o.qualite))
    return o
}

final class Capteur: NSObject, SCStreamOutput, SCStreamDelegate {
    let options: Options
    let file = DispatchQueue(label: "capture-fenetre")
    let contexte = CIContext(options: [.cacheIntermediates: false])
    let espace = CGColorSpace(name: CGColorSpace.sRGB)!
    var flux: SCStream?
    var fenetreId: CGWindowID = 0
    var taille = CGSize.zero
    var numero = 0
    /// Les pixels de la dernière image envoyée (BGRA, lignes serrées) : NØDE CAD redessine sa
    /// fenêtre en continu ; on ne garde que ce qui a changé, et rien quand rien n'a changé.
    var precedente = [UInt8]()
    var largeurPrec = 0
    var hauteurPrec = 0
    /// Le pont a demandé une image entière (un casque arrive, ou a pris du retard).
    var entiereDemandee = false
    /// Pas d'envoi avant cette heure (secondes) : une image entière laisse au casque le temps de la poser.
    var prochainEnvoi: Double = 0
    /// La fenêtre était-elle visible à la dernière vérification ? (nil : pas encore regardé)
    var etaitVisible: Bool?
    var dernierRappel: Double = 0

    init(options: Options) {
        self.options = options
    }

    /// La plus grande fenêtre du processus (la fenêtre principale de NØDE CAD).
    func trouverFenetre() async throws -> SCWindow {
        let contenu = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
        let siennes = contenu.windows.filter {
            $0.owningApplication?.processID == options.pid && $0.windowLayer == 0 && $0.frame.width >= 200 && $0.frame.height >= 150
        }
        guard let f = siennes.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else {
            erreur("aucune fenêtre du processus \(options.pid)", 4)
        }
        return f
    }

    func configuration(_ t: CGSize) -> SCStreamConfiguration {
        let c = SCStreamConfiguration()
        c.width = max(16, Int((t.width * options.echelle).rounded()))
        c.height = max(16, Int((t.height * options.echelle).rounded()))
        // La fenêtre est lue deux fois plus vite que le rythme des images entières : les petits
        // morceaux (un bouton qui s'allume, un chiffre tapé) partent sans attendre.
        c.minimumFrameInterval = CMTime(value: 1, timescale: min(60, options.ips * 2))
        c.pixelFormat = kCVPixelFormatType_32BGRA
        c.showsCursor = false
        c.queueDepth = 4
        c.ignoreShadowsSingleWindow = true
        return c
    }

    func demarrer() async {
        do {
            let f = try await trouverFenetre()
            fenetreId = f.windowID
            taille = f.frame.size
            let s = SCStream(filter: SCContentFilter(desktopIndependentWindow: f), configuration: configuration(taille), delegate: self)
            try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: file)
            try await s.startCapture()
            flux = s
            surveillerTaille()
        } catch {
            let texte = "\(error)"
            if !CGPreflightScreenCaptureAccess() || texte.contains("TCC") || texte.contains("declined") {
                erreur("capture refusée : autorisez « Enregistrement de l'écran » pour l'appli qui lance le pont (\(texte))", 3)
            }
            erreur("capture impossible : \(texte)", 5)
        }
    }

    /// Chaque seconde : si la fenêtre change de taille, l'image suit ; si elle est cachée, on le
    /// dit et on la remet devant.
    func surveillerTaille() {
        Task {
            while true {
                guard let contenu = try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false) else {
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                    continue
                }
                guard let f = contenu.windows.first(where: { $0.windowID == fenetreId }) else { erreur("fenêtre fermée", 5) }
                if f.frame.size != taille, let s = flux {
                    taille = f.frame.size
                    try? await s.updateConfiguration(configuration(taille))
                }
                surveillerVisibilite(f)
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    /// La fenêtre est-elle visible sur le Mac : à l'écran, et pas entièrement sous la fenêtre d'une autre appli ?
    func visible(_ f: SCWindow) -> Bool {
        guard f.isOnScreen else { return false }
        let dessus = (CGWindowListCopyWindowInfo([.optionOnScreenAboveWindow, .excludeDesktopElements], f.windowID) as? [[String: Any]]) ?? []
        for autre in dessus {
            guard (autre[kCGWindowLayer as String] as? Int) == 0,
                  (autre[kCGWindowOwnerPID as String] as? pid_t) != options.pid,
                  ((autre[kCGWindowAlpha as String] as? Double) ?? 1) > 0.9,
                  let bornes = autre[kCGWindowBounds as String] as? [String: Any],
                  let r = CGRect(dictionaryRepresentation: bornes as CFDictionary) else { continue }
            if r.insetBy(dx: -2, dy: -2).contains(f.frame) { return false }
        }
        return true
    }

    func surveillerVisibilite(_ f: SCWindow) {
        let v = visible(f)
        if v != etaitVisible {
            etaitVisible = v
            FileHandle.standardError.write(Data((v ? "ETAT visible\n" : "ETAT cachee\n").utf8))
        }
        let maintenant = ProcessInfo.processInfo.systemUptime
        if !v && maintenant - dernierRappel > 6 {
            dernierRappel = maintenant
            ramenerDevant()
        }
    }

    /// Remet NØDE CAD au premier plan (macOS change de bureau s'il le faut).
    func ramenerDevant() {
        guard let app = NSRunningApplication(processIdentifier: options.pid) else { return }
        app.unhide()
        if let url = app.bundleURL, url.pathExtension == "app" {
            // Par le lanceur de macOS, comme un clic sur l'icône du Dock : toujours accepté.
            let c = NSWorkspace.OpenConfiguration()
            c.activates = true
            NSWorkspace.shared.openApplication(at: url, configuration: c) { _, _ in }
        } else {
            // Un programme lancé à la main : macOS refuse souvent (seule l'appli active peut passer la main).
            FileHandle.standardError.write(Data("ETAT sans-appli\n".utf8))
        }
        _ = app.activate(options: [.activateAllWindows])
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer tampon: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, tampon.isValid, let image = tampon.imageBuffer else { return }
        // Seulement les images nouvelles (pas celles qui disent « rien n'a changé »).
        if let infos = CMSampleBufferGetSampleAttachmentsArray(tampon, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
           let brut = infos.first?[.status] as? Int, let statut = SCFrameStatus(rawValue: brut), statut != .complete {
            return
        }
        let largeur = CVPixelBufferGetWidth(image)
        let hauteur = CVPixelBufferGetHeight(image)
        // Trop tôt après le dernier envoi : cette image attend (ses changements partiront avec la suivante).
        let maintenant = ProcessInfo.processInfo.systemUptime
        if maintenant < prochainEnvoi && !entiereDemandee { return }
        // Ce qui a changé depuis la dernière image envoyée (rien : on n'envoie rien).
        var zones = comparer(image)
        if zones.isEmpty { return }
        let surface = zones.reduce(0) { $0 + $1.width * $1.height }
        if surface * 10 > largeur * hauteur * 6 { zones = [Zone(minX: 0, minY: 0, maxX: largeur, maxY: hauteur)] }
        // Une grande surface : au rythme des images entières ; de petits morceaux : deux fois plus vite.
        let grande = surface * 4 > largeur * hauteur
        prochainEnvoi = maintenant + (grande ? 1.0 : 0.45) / Double(options.ips)
        if options.journal {
            let texte = zones.map { "\($0.width)×\($0.height) en (\($0.minX),\($0.minY))" }.joined(separator: " + ")
            FileHandle.standardError.write(Data("image : \(texte)\n".utf8))
        }
        let source = CIImage(cvPixelBuffer: image)
        for zone in zones { envoyer(source, zone, largeur, hauteur) }
    }

    /// Encode un rectangle de l'image (ou l'image entière) en JPEG et l'écrit sur la sortie.
    func envoyer(_ source: CIImage, _ zone: Zone, _ largeur: Int, _ hauteur: Int) {
        var ci = source
        var entete: [String: Any] = ["lp": Double(taille.width), "hp": Double(taille.height)]
        if zone.width == largeur && zone.height == hauteur {
            entete["l"] = largeur
            entete["h"] = hauteur
        } else {
            // Core Image compte les lignes depuis le bas.
            ci = ci.cropped(to: CGRect(x: zone.minX, y: hauteur - zone.maxY, width: zone.width, height: zone.height))
            entete["l"] = zone.width
            entete["h"] = zone.height
            entete["x"] = zone.minX
            entete["y"] = zone.minY
            entete["L"] = largeur
            entete["H"] = hauteur
        }
        let cle = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
        guard let jpeg = contexte.jpegRepresentation(of: ci, colorSpace: espace, options: [cle: options.qualite]) else { return }
        numero += 1
        entete["n"] = numero
        guard let json = try? JSONSerialization.data(withJSONObject: entete) else { return }
        var paquet = Data("NVRF".utf8)
        var l = UInt32(json.count).littleEndian
        paquet.append(Data(bytes: &l, count: 4))
        paquet.append(json)
        var j = UInt32(jpeg.count).littleEndian
        paquet.append(Data(bytes: &j, count: 4))
        paquet.append(jpeg)
        FileHandle.standardOutput.write(paquet)
    }

    /// Un rectangle de pixels : [minX, maxX[ × [minY, maxY[, lignes comptées depuis le haut.
    struct Zone {
        var minX: Int
        var minY: Int
        var maxX: Int
        var maxY: Int
        var width: Int { maxX - minX }
        var height: Int { maxY - minY }
    }

    /// Compare l'image à la dernière envoyée et la garde. Renvoie les rectangles qui ont changé
    /// (des bandes séparées par au moins 48 lignes intactes, six au plus), arrondis à des blocs
    /// de 16 pixels (ceux du JPEG) ; toute l'image si elle est demandée entière ou si sa taille
    /// a changé ; rien si rien n'a changé.
    func comparer(_ image: CVPixelBuffer) -> [Zone] {
        CVPixelBufferLockBaseAddress(image, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(image) else { return [] }
        let l = CVPixelBufferGetWidth(image)
        let h = CVPixelBufferGetHeight(image)
        let parLigne = CVPixelBufferGetBytesPerRow(image)
        let octets = l * 4
        let tout = Zone(minX: 0, minY: 0, maxX: l, maxY: h)
        let nouvelle = precedente.count != octets * h || largeurPrec != l || hauteurPrec != h
        if nouvelle {
            precedente = [UInt8](repeating: 0, count: octets * h)
            largeurPrec = l
            hauteurPrec = h
        }
        var zones = [Zone]()
        precedente.withUnsafeMutableBytes { garde in
            let avant = garde.baseAddress!
            if !nouvelle && !entiereDemandee {
                // Une bande en cours : ses lignes extrêmes et ses bords gauche et droit.
                var haut = -1
                var bas = -1
                var gauche = l
                var droite = -1
                let fermer = {
                    if haut < 0 { return }
                    zones.append(Zone(minX: gauche / 16 * 16, minY: haut / 16 * 16, maxX: min(l, (droite / 16 + 1) * 16), maxY: min(h, (bas / 16 + 1) * 16)))
                    haut = -1
                    gauche = l
                    droite = -1
                }
                for y in 0..<h {
                    let a = base.advanced(by: y * parLigne)
                    let b = avant.advanced(by: y * octets)
                    if memcmp(a, b, octets) == 0 { continue }
                    // Loin de la bande en cours : c'est un autre changement, une autre bande.
                    if haut >= 0 && y - bas > 48 && zones.count < 5 { fermer() }
                    if haut < 0 { haut = y }
                    bas = y
                    // Les bords gauche et droit de ce qui a changé sur cette ligne.
                    let pa = a.assumingMemoryBound(to: UInt32.self)
                    let pb = b.assumingMemoryBound(to: UInt32.self)
                    var x = 0
                    while x < gauche && pa[x] == pb[x] { x += 1 }
                    if x < gauche { gauche = x }
                    x = l - 1
                    while x > droite && pa[x] == pb[x] { x -= 1 }
                    if x > droite { droite = x }
                }
                fermer()
            }
            // On garde la nouvelle image pour la prochaine comparaison.
            for y in 0..<h { memcpy(avant.advanced(by: y * octets), base.advanced(by: y * parLigne), octets) }
            if nouvelle || entiereDemandee { zones = [tout] }
        }
        if !zones.isEmpty { entiereDemandee = false }
        return zones
    }

    /// Le pont écrit « E » sur l'entrée quand un casque a besoin d'une image entière.
    func ecouterEntree() {
        let entree = FileHandle.standardInput
        DispatchQueue.global(qos: .utility).async {
            while true {
                let donnees = entree.availableData
                if donnees.isEmpty { return } // le pont a fermé l'entrée
                if donnees.contains(UInt8(ascii: "E")) { self.file.async { self.entiereDemandee = true } }
            }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        erreur("flux arrêté : \(error)", 5)
    }
}

signal(SIGPIPE, SIG_DFL)
let capteur = Capteur(options: lireOptions())
capteur.ecouterEntree()
Task { await capteur.demarrer() }
dispatchMain()
