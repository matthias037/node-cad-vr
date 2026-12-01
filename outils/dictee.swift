// Dictée pour le pont VR : reconnaît ce qu'on dit dans le casque, en français, SUR CE MAC
// (reconnaissance vocale de macOS, « requiresOnDeviceRecognition ») : rien ne part ailleurs,
// rien n'est payant.
//
// Le pont compile ce fichier tout seul (swiftc, avec outils/dictee-Info.plist glissé dans le
// programme : macOS l'exige pour la reconnaissance vocale) et le lance. Il lui passe le son du
// micro sur l'entrée : du PCM 16 kHz, mono, entiers 16 bits petit-boutistes, sans en-tête.
// L'outil repère seul les phrases (du son, puis un silence) et écrit une ligne JSON par résultat :
//   {"type":"etat","pret":true}                          prêt à écouter
//   {"type":"etat","pret":false,"raison":"…"}            pas possible (autorisation, langue…)
//   {"type":"parole","n":3}                              quelqu'un commence à parler
//   {"type":"partiel","n":3,"texte":"mesure"}            ce qui est compris pour l'instant
//   {"type":"final","n":3,"texte":"mesure le diamètre","ms":180}   la phrase est finie
//                                                        (ms : temps de reconnaissance après la fin)
//   {"type":"fin","n":3}                                 la phrase n'a rien donné
//
//   dictee [--langue fr-FR] [--mots "mesure,éclate,annule"] [--silence 0.45] [--journal]
//   dictee --verifier     dit si la reconnaissance est permise et possible (sans rien demander)
//
// Codes de sortie : 2 options, 3 autorisation refusée, 4 reconnaissance indisponible.
//
// macOS demande une fois l'autorisation « Reconnaissance vocale » pour l'appli qui lance le pont
// (Terminal par exemple) : Réglages Système > Confidentialité et sécurité > Reconnaissance vocale.

import AVFoundation
import Foundation
import Speech

struct Options {
    var langue = "fr-FR"
    var mots: [String] = []
    var silence = 0.45
    var verifier = false
    var journal = false
}

func lireOptions() -> Options {
    var o = Options()
    var a = Array(CommandLine.arguments.dropFirst())
    func suivant(_ nom: String) -> String {
        guard !a.isEmpty else {
            FileHandle.standardError.write("\(nom) : valeur manquante\n".data(using: .utf8)!)
            exit(2)
        }
        return a.removeFirst()
    }
    while !a.isEmpty {
        let nom = a.removeFirst()
        switch nom {
        case "--langue": o.langue = suivant(nom)
        case "--mots": o.mots = suivant(nom).split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        case "--silence": o.silence = min(2, max(0.2, Double(suivant(nom)) ?? 0.45))
        case "--verifier": o.verifier = true
        case "--journal": o.journal = true
        default:
            FileHandle.standardError.write("option inconnue : \(nom)\n".data(using: .utf8)!)
            exit(2)
        }
    }
    return o
}

let options = lireOptions()
setvbuf(stdout, nil, _IOLBF, 0)

// macOS demande l'autorisation au nom du programme « responsable » : d'habitude celui qui a
// lancé le pont (Terminal, un éditeur…), qui n'a pas prévu la reconnaissance vocale, et macOS
// arrête alors l'outil. L'outil se relance donc une fois en se déclarant responsable de lui-même
// (comme le font les navigateurs pour leurs programmes auxiliaires) : la demande d'autorisation
// porte alors son nom et son explication (outils/dictee-Info.plist).
@_silgen_name("responsibility_spawnattrs_setdisclaim")
func responsibility_spawnattrs_setdisclaim(_ attrs: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

func seRelancerResponsable() {
    if getenv("NODECAD_VR_DICTEE_SEULE") != nil { return }
    setenv("NODECAD_VR_DICTEE_SEULE", "1", 1)
    var attributs: posix_spawnattr_t? = nil
    guard posix_spawnattr_init(&attributs) == 0 else { return }
    defer { posix_spawnattr_destroy(&attributs) }
    // « SETEXEC » : le nouveau programme prend la place de celui-ci (même numéro, mêmes tuyaux).
    guard posix_spawnattr_setflags(&attributs, Int16(POSIX_SPAWN_SETEXEC)) == 0,
          responsibility_spawnattrs_setdisclaim(&attributs, 1) == 0 else { return }
    var chemin = [CChar](repeating: 0, count: Int(PATH_MAX))
    var taille = UInt32(chemin.count)
    guard _NSGetExecutablePath(&chemin, &taille) == 0 else { return }
    var arguments: [UnsafeMutablePointer<CChar>?] = CommandLine.arguments.map { strdup($0) }
    arguments.append(nil)
    var pid: pid_t = 0
    // Ne revient que si la relance a échoué : on continue alors tel quel.
    _ = posix_spawn(&pid, chemin, nil, &attributs, arguments, environ)
}
seRelancerResponsable()

func ecrire(_ objet: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: objet, options: [.withoutEscapingSlashes, .sortedKeys]),
          let s = String(data: d, encoding: .utf8) else { return }
    print(s)
    fflush(stdout)
}

func noter(_ texte: String) {
    if options.journal { FileHandle.standardError.write("\(texte)\n".data(using: .utf8)!) }
}

func nomAutorisation(_ s: SFSpeechRecognizerAuthorizationStatus) -> String {
    switch s {
    case .authorized: return "accordee"
    case .denied: return "refusee"
    case .restricted: return "restreinte"
    case .notDetermined: return "a-demander"
    @unknown default: return "inconnue"
    }
}

/** Pourquoi la reconnaissance n'est pas possible sur ce Mac (nil : elle l'est). */
func empechement(_ r: SFSpeechRecognizer?) -> String? {
    guard let r = r else { return "macOS ne reconnaît pas la langue « \(options.langue) »" }
    if !r.supportsOnDeviceRecognition {
        return "la reconnaissance sur ce Mac n'est pas installée pour « \(options.langue) » (Réglages Système > Clavier > Dictée : l'activer et choisir le français)"
    }
    if !r.isAvailable { return "la reconnaissance vocale de macOS n'est pas disponible pour l'instant" }
    return nil
}

let reconnaisseur = SFSpeechRecognizer(locale: Locale(identifier: options.langue))

if options.verifier {
    let autorisation = nomAutorisation(SFSpeechRecognizer.authorizationStatus())
    var etat: [String: Any] = ["type": "etat", "autorisation": autorisation, "langue": options.langue]
    if let raison = empechement(reconnaisseur) { etat["raison"] = raison }
    etat["pret"] = autorisation == "accordee" && etat["raison"] == nil
    ecrire(etat)
    exit(0)
}

// ---------------------------------------------------------------------------------------------
// L'écoute : découper le son en phrases, les donner à macOS, écrire ce qu'il comprend.

let FREQUENCE = 16000.0
/** Une tranche de son : 20 ms. */
let TRANCHE = 320
/** Ce qu'on garde d'avant la parole, pour ne pas couper le début du mot (0,3 s). */
let AVANCE = 15
/** Une phrase est coupée d'office au bout de 12 s. */
let TRANCHES_MAX = 600

/** Une phrase : du son entre deux silences. */
final class Phrase {
    let n: Int
    /** Les tranches pas encore données à macOS. */
    var tranches: [[Float]]
    /** La parole est finie (silence) : il ne reste qu'à conclure. */
    var finie = false
    var finDeParole = Date()
    init(_ n: Int, _ tranches: [[Float]]) {
        self.n = n
        self.tranches = tranches
    }
}

final class Ecoute {
    let reconnaisseur: SFSpeechRecognizer
    let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: FREQUENCE, channels: 1, interleaved: false)!
    var reste = [Float]()
    var avance = [[Float]]()
    var bruit: Float = 0.004
    var fortes = 0
    var calmes = 0
    var tranches = 0
    var numero = 0
    var dernierSon = Date()
    /** Quelqu'un parle en ce moment (la dernière phrase de la file n'est pas finie). */
    var enParole = false
    /**
     * Les phrases, dans l'ordre. macOS n'en reconnaît qu'une à la fois : la première est chez
     * lui (`requete`), les suivantes attendent leur tour avec leur son.
     */
    var file = [Phrase]()
    var requete: SFSpeechAudioBufferRecognitionRequest?
    var tache: SFSpeechRecognitionTask?
    var enConclusion = false
    var dernierTexte = ""
    var termine = false

    init(_ r: SFSpeechRecognizer) {
        reconnaisseur = r
    }

    /** Du son arrive (octets PCM 16 bits). */
    func recevoir(_ donnees: Data) {
        dernierSon = Date()
        donnees.withUnsafeBytes { (octets: UnsafeRawBufferPointer) in
            let n = octets.count / 2
            reste.reserveCapacity(reste.count + n)
            for i in 0..<n {
                let v = Int16(littleEndian: octets.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))
                reste.append(Float(v) / 32768)
            }
        }
        var debut = 0
        while reste.count - debut >= TRANCHE {
            traiter(Array(reste[debut..<(debut + TRANCHE)]))
            debut += TRANCHE
        }
        if debut > 0 { reste.removeFirst(debut) }
        avancer()
    }

    func traiter(_ tranche: [Float]) {
        var somme: Float = 0
        for v in tranche { somme += v * v }
        let force = (somme / Float(tranche.count)).squareRoot()
        let seuil = max(0.008, bruit * 3)
        let parle = force > seuil
        if !enParole {
            // Au repos : on suit le bruit de fond, et on garde les dernières tranches.
            if !parle { bruit += (force - bruit) * 0.05 }
            avance.append(tranche)
            if avance.count > AVANCE { avance.removeFirst() }
            fortes = parle ? fortes + 1 : 0
            // Deux tranches fortes de suite (40 ms) : quelqu'un parle (un clic ne suffit pas).
            if fortes >= 2 {
                numero += 1
                file.append(Phrase(numero, avance))
                avance.removeAll()
                enParole = true
                calmes = 0
                fortes = 0
                tranches = 0
                ecrire(["type": "parole", "n": numero])
            }
            return
        }
        file.last?.tranches.append(tranche)
        tranches += 1
        calmes = parle ? 0 : calmes + 1
        if Double(calmes) * 0.02 >= options.silence || tranches >= TRANCHES_MAX { finirParole() }
    }

    /** La parole s'arrête : la phrase n'attend plus que sa conclusion. */
    func finirParole() {
        guard enParole, let phrase = file.last else { return }
        enParole = false
        phrase.finie = true
        phrase.finDeParole = Date()
    }

    /** Donne à macOS ce qui peut l'être : ouvre la première phrase, lui passe son son, la conclut. */
    func avancer() {
        guard let phrase = file.first, !enConclusion else {
            sortirSiFini()
            return
        }
        if requete == nil { ouvrir(phrase) }
        for t in phrase.tranches { ajouter(t) }
        phrase.tranches.removeAll()
        guard phrase.finie else { return }
        requete?.endAudio()
        enConclusion = true
        let n = phrase.n
        // S'il ne conclut pas (cela arrive sur un bruit), on n'attend pas plus de 4 s.
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
            self?.conclure(n, nil)
        }
    }

    func ouvrir(_ phrase: Phrase) {
        let n = phrase.n
        let r = SFSpeechAudioBufferRecognitionRequest()
        r.requiresOnDeviceRecognition = true
        r.shouldReportPartialResults = true
        r.taskHint = .search
        r.addsPunctuation = false
        if !options.mots.isEmpty { r.contextualStrings = options.mots }
        requete = r
        dernierTexte = ""
        tache = reconnaisseur.recognitionTask(with: r) { [weak self] resultat, erreur in
            // Les réponses de macOS arrivent sur le fil principal, comme le son.
            guard let self = self, self.file.first?.n == n else { return }
            if let resultat = resultat {
                let texte = resultat.bestTranscription.formattedString
                if resultat.isFinal {
                    self.conclure(n, texte)
                } else if texte != self.dernierTexte {
                    self.dernierTexte = texte
                    ecrire(["type": "partiel", "n": n, "texte": texte])
                }
            } else if erreur != nil {
                noter("phrase \(n) : \(erreur!.localizedDescription)")
                // macOS n'a rien reconnu de plus : on garde ce qu'il avait compris jusque-là.
                self.conclure(n, nil)
            }
        }
    }

    func ajouter(_ tranche: [Float]) {
        guard let r = requete, let tampon = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(tranche.count)) else { return }
        tampon.frameLength = AVAudioFrameCount(tranche.count)
        tranche.withUnsafeBufferPointer { p in
            tampon.floatChannelData![0].update(from: p.baseAddress!, count: tranche.count)
        }
        r.append(tampon)
    }

    /** macOS a fini la première phrase (`texte` nil : il n'a rien dit de plus). */
    func conclure(_ n: Int, _ texte: String?) {
        guard let phrase = file.first, phrase.n == n else { return }
        // Une erreur de macOS peut conclure la phrase avant le silence.
        if !phrase.finie {
            requete?.endAudio()
            if enParole && file.last === phrase { enParole = false }
            phrase.finDeParole = Date()
        }
        file.removeFirst()
        requete = nil
        // Si macOS n'a pas conclu de lui-même, on lui dit d'arrêter : une seule phrase à la fois.
        if texte == nil { tache?.cancel() }
        tache = nil
        enConclusion = false
        let propre = (texte ?? dernierTexte).trimmingCharacters(in: .whitespacesAndNewlines)
        if propre.isEmpty {
            ecrire(["type": "fin", "n": n])
        } else {
            ecrire(["type": "final", "n": n, "texte": propre, "ms": Int(Date().timeIntervalSince(phrase.finDeParole) * 1000)])
        }
        avancer()
    }

    /** Le son s'est arrêté net au milieu d'une phrase (écoute coupée) : on la conclut quand même. */
    func surveiller() {
        if enParole && Date().timeIntervalSince(dernierSon) > 0.8 {
            finirParole()
            avancer()
        }
    }

    /** L'entrée est fermée : on conclut ce qui reste, puis on s'en va. */
    func terminer() {
        termine = true
        finirParole()
        avancer()
    }

    func sortirSiFini() {
        if termine && file.isEmpty { exit(0) }
    }
}

// L'écoute et sa minuterie vivent jusqu'à la fin du programme (les réponses de macOS arrivent
// encore après la fermeture de l'entrée).
var ecouteEnCours: Ecoute?
var minuterieEnCours: DispatchSourceTimer?

func demarrer() {
    if let raison = empechement(reconnaisseur) {
        ecrire(["type": "etat", "pret": false, "raison": raison])
        exit(4)
    }
    let ecoute = Ecoute(reconnaisseur!)
    ecouteEnCours = ecoute
    ecrire(["type": "etat", "pret": true, "langue": options.langue])
    let minuterie = DispatchSource.makeTimerSource(queue: .main)
    minuterie.schedule(deadline: .now() + 0.2, repeating: 0.2)
    minuterie.setEventHandler { ecoute.surveiller() }
    minuterie.resume()
    minuterieEnCours = minuterie
    // Le son est lu sur un fil à part, et traité sur le fil principal.
    Thread.detachNewThread {
        let entree = FileHandle.standardInput
        while true {
            let donnees = entree.availableData
            if donnees.isEmpty { break }
            DispatchQueue.main.async { ecoute.recevoir(donnees) }
        }
        DispatchQueue.main.async { ecoute.terminer() }
    }
}

switch SFSpeechRecognizer.authorizationStatus() {
case .authorized:
    demarrer()
case .notDetermined:
    // macOS montre sa fenêtre d'autorisation : on attend la réponse.
    ecrire(["type": "etat", "pret": false, "raison": "autorisation à donner : une fenêtre de macOS demande la « Reconnaissance vocale »", "attente": true])
    SFSpeechRecognizer.requestAuthorization { reponse in
        DispatchQueue.main.async {
            if reponse == .authorized {
                demarrer()
            } else {
                ecrire(["type": "etat", "pret": false, "raison": "reconnaissance vocale refusée (Réglages Système > Confidentialité et sécurité > Reconnaissance vocale)"])
                exit(3)
            }
        }
    }
default:
    ecrire(["type": "etat", "pret": false, "raison": "reconnaissance vocale refusée (Réglages Système > Confidentialité et sécurité > Reconnaissance vocale)"])
    exit(3)
}

dispatchMain()
