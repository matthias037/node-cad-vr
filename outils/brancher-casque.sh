#!/bin/zsh
# Relie le Meta Quest au pont VR par le câble USB-C.
#
# « adb reverse » fait voir au casque le port du pont comme s'il était chez lui : la page
# s'ouvre sur http://localhost, que le navigateur du casque tient pour sûr. Pas de certificat,
# pas besoin de Wi-Fi.
#
#   outils/brancher-casque.sh             port 8686 (celui du pont par défaut)
#   outils/brancher-casque.sh 8696        un autre port (même nombre que --port-page)
#   outils/brancher-casque.sh --sans-fil  après un premier branchement : passe adb en Wi-Fi,
#                                         on peut alors débrancher le câble (à refaire après
#                                         un redémarrage du casque)
#
# Avant la première fois : mode développeur du casque (appli Meta Horizon sur le téléphone),
# et adb sur le Mac : brew install --cask android-platform-tools

set -u
SANS_FIL=0
PORT=8686
for a in "$@"; do
  case "$a" in
    --sans-fil) SANS_FIL=1 ;;
    <->) PORT="$a" ;;
    *) echo "Option inconnue : $a (voir l'en-tête de ce script)"; exit 2 ;;
  esac
done

ADB="$(command -v adb || true)"
[ -z "$ADB" ] && [ -x "$HOME/Library/Android/sdk/platform-tools/adb" ] && ADB="$HOME/Library/Android/sdk/platform-tools/adb"
if [ -z "$ADB" ]; then
  echo "adb n'est pas installé sur ce Mac. Installez-le une fois avec :"
  echo "  brew install --cask android-platform-tools"
  exit 1
fi

# Les casques vus par adb (une ligne « numéro<TAB>device » chacun).
casques=("${(@f)$("$ADB" devices | awk 'NR>1 && $2=="device" {print $1}')}")
casques=(${casques:#})
refuses="$("$ADB" devices | awk 'NR>1 && $2=="unauthorized" {print $1}')"
if [ ${#casques[@]} -eq 0 ]; then
  if [ -n "$refuses" ]; then
    echo "Le casque attend votre accord : mettez-le, acceptez « Autoriser le débogage USB »"
    echo "(cochez « Toujours autoriser depuis cet ordinateur »), puis relancez ce script."
  else
    echo "Aucun casque vu par adb. Vérifiez :"
    echo "  - le câble USB-C est branché (un câble qui transporte les données, pas seulement la charge) ;"
    echo "  - le mode développeur est activé (appli Meta Horizon > Casque > Mode développeur) ;"
    echo "  - le casque est allumé et déverrouillé."
  fi
  exit 1
fi
CASQUE="${ANDROID_SERIAL:-${casques[1]}}"
[ ${#casques[@]} -gt 1 ] && echo "Plusieurs appareils vus (${casques[*]}) : j'utilise $CASQUE (ANDROID_SERIAL pour en choisir un autre)."

if [ "$SANS_FIL" = 1 ]; then
  IP="$("$ADB" -s "$CASQUE" shell ip -f inet addr show wlan0 2>/dev/null | awk '/inet /{sub(/\/.*/, "", $2); print $2; exit}')"
  if [ -z "$IP" ]; then
    echo "Le casque n'a pas d'adresse Wi-Fi : est-il sur le même réseau que le Mac ?"
    exit 1
  fi
  "$ADB" -s "$CASQUE" tcpip 5555 >/dev/null && sleep 2
  if ! "$ADB" connect "$IP:5555" | grep -q connected; then
    echo "Connexion adb sans fil impossible vers $IP:5555."
    exit 1
  fi
  CASQUE="$IP:5555"
  echo "adb passe par le Wi-Fi ($CASQUE) : vous pouvez débrancher le câble."
fi

if ! "$ADB" -s "$CASQUE" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null; then
  echo "adb reverse a échoué."
  exit 1
fi
echo "Casque relié : dans le casque, http://localhost:$PORT mène au pont VR de ce Mac."

if ! curl -s -o /dev/null -m 2 "http://localhost:$PORT/etat"; then
  echo "Attention : le pont ne répond pas encore sur le port $PORT. Lancez-le dans un autre terminal :"
  echo "  npm start   (dans le dossier du pont VR)"
fi

# Ouvre la page dans le navigateur du casque (sans effet si le navigateur ne répond pas).
if "$ADB" -s "$CASQUE" shell am start -a android.intent.action.VIEW -d "http://localhost:$PORT" com.oculus.browser >/dev/null 2>&1; then
  echo "Page ouverte dans le navigateur du casque : appuyez sur « Entrer en réalité mixte »."
else
  echo "Ouvrez le navigateur du casque à l'adresse http://localhost:$PORT"
fi
