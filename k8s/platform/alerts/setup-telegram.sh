#!/usr/bin/env bash
# Configure l'alerte Telegram du cluster en une commande :
#   ./k8s/platform/alerts/setup-telegram.sh
#
# Te demande le token du bot (saisie masquée), vérifie qu'il est valide auprès de Telegram,
# retrouve ton chat id tout seul, crée/remplace le secret Kubernetes puis envoie un message de test.
set -euo pipefail

NS=argocd
SECRET=telegram-alert

command -v kubectl >/dev/null || { echo "kubectl introuvable"; exit 1; }
command -v curl >/dev/null || { echo "curl introuvable"; exit 1; }
command -v jq >/dev/null || { echo "jq introuvable (sudo apt install jq)"; exit 1; }

echo "1) Colle le token COMPLET donné par @BotFather (forme 123456789:AAH...)."
echo "   Si tu n'as que la partie après les deux-points, je te demanderai le numéro ensuite."
read -r -s -p "Token : " TOKEN; echo
TOKEN=$(echo -n "$TOKEN" | tr -d '[:space:]"'"'"'')
TOKEN=${TOKEN#bot}   # au cas où "bot123:..." a été collé depuis une URL

if [[ "$TOKEN" != *:* ]]; then
  read -r -p "Numéro du bot (les chiffres avant le « : ») : " NUM
  NUM=$(echo -n "$NUM" | tr -d '[:space:]')
  TOKEN="${NUM}:${TOKEN}"
fi

if ! [[ "$TOKEN" =~ ^[0-9]{6,12}:[A-Za-z0-9_-]{30,45}$ ]]; then
  echo "✗ Format de token invalide (attendu : chiffres, « : », puis ~35 caractères)."; exit 1
fi

ME=$(curl -s -m 15 "https://api.telegram.org/bot${TOKEN}/getMe")
if ! echo "$ME" | jq -e '.ok == true' >/dev/null 2>&1; then
  echo "✗ Telegram refuse ce token : $(echo "$ME" | jq -r '.description // "pas de réponse"')"; exit 1
fi
BOT=$(echo "$ME" | jq -r '.result.username')
echo "✓ Token valide — bot @${BOT}"

echo
echo "2) Ouvre Telegram, va sur @${BOT} et envoie-lui n'importe quel message (ex: /start)."
read -r -p "   Appuie sur Entrée quand c'est fait… " _

CHAT_ID=""
for _ in 1 2 3; do
  UPD=$(curl -s -m 15 "https://api.telegram.org/bot${TOKEN}/getUpdates")
  CHAT_ID=$(echo "$UPD" | jq -r '[.result[] | (.message // .my_chat_member // .channel_post) | .chat.id | select(. != null)] | last // empty')
  [[ -n "$CHAT_ID" ]] && break
  sleep 2
done
if [[ -z "$CHAT_ID" ]]; then
  read -r -p "Aucun message trouvé. Entre ton chat id à la main (ou Ctrl+C) : " CHAT_ID
fi
[[ "$CHAT_ID" =~ ^-?[0-9]+$ ]] || { echo "✗ chat id invalide : $CHAT_ID"; exit 1; }
echo "✓ Chat id : ${CHAT_ID}"

echo
echo "3) Enregistrement du secret dans le cluster…"
kubectl -n "$NS" delete secret "$SECRET" --ignore-not-found >/dev/null
kubectl -n "$NS" create secret generic "$SECRET" \
  --from-literal=BOT_TOKEN="$TOKEN" --from-literal=CHAT_ID="$CHAT_ID" >/dev/null
echo "✓ secret/${SECRET} créé"

echo
echo "4) Message de test…"
R=$(curl -s -m 15 "https://api.telegram.org/bot${TOKEN}/sendMessage" \
  --data-urlencode "chat_id=${CHAT_ID}" \
  --data-urlencode "text=✅ Agora : alertes Telegram configurées. Tu seras prévenu si ArgoCD ou un déploiement tombe.")
if echo "$R" | jq -e '.ok == true' >/dev/null; then
  echo "✓ Message envoyé — regarde ton téléphone."
else
  echo "✗ Échec d'envoi : $(echo "$R" | jq -r '.description')"; exit 1
fi
