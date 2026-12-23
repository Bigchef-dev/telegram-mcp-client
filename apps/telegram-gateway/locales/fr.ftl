# Catalogue français de la passerelle Telegram.
# Les identifiants de message sont en kebab-case, sans point.

# --- Système ---
system-unexpected-error = ❌ Une erreur inattendue s'est produite. Veuillez réessayer.

# --- Commandes ---
cmd-start =
    👋 Bienvenue ! Envoyez un message pour parler à l'agent.
    Commandes :
    /language — choisir la langue du bot
    /stop — interrompre l'exécution en cours
    /clear — Oublie la conversation
    /help — Affiche la liste des commandes
cmd-help =
    🤖 Commandes disponibles
    /start — message de bienvenue
    /help — Affiche la liste des commandes
    /ping — test de connectivité
    /language — choisir la langue du bot
    /memory — informations sur la mémoire de conversation
    /memory_stats — statistiques détaillées de mémoire
    /clear — effacer l'historique de cette conversation
    /stop — interrompre l'exécution en cours
    /inspect [trace_id] — télécharger une trace d'exécution
    /whoami — afficher l'identité et la dernière trace
    /verbose [on|off] — afficher ou masquer les détails de diagnostic
cmd-ping = 🏓 Pong !
cmd-memory =
    🧠 Mémoire de conversation
    thread : { $thread }
    profondeur d'historique : { $depth }
    La mémoire sémantique/de travail de l'agent est conservée par le serveur Mastra (LibSQL).
cmd-memory-messages = { $count ->
    [one] messages stockés : { $count }
   *[other] messages stockés : { $count }
  }
cmd-memory-stats =
    📊 Statistiques de mémoire
    chat_id : { $chatId }
    user_id : { $userId }
    messages : { $count }
    profondeur d'historique : { $depth }
    dernier message : { $last }
cmd-clear-success = ✅ Votre historique de conversation a été effacé.
cmd-clear-success-remote = ✅ Votre historique de conversation et la mémoire de l'agent ont été effacés.
cmd-clear-failed = ❌ Impossible d'effacer l'historique de la conversation.
cmd-clear-partial = ⚠️ Historique local effacé, mais la mémoire n'a pas pu être effacée (le serveur Mastra est-il démarré ?).
cmd-stop-stopped = ⏹️ Exécution arrêtée.
cmd-stop-none = Aucune exécution en cours. Le verrou résiduel a été libéré.
cmd-inspect-none = Aucune trace disponible.
cmd-inspect-not-found = Trace introuvable ou expirée.
cmd-whoami = 🪪 <b>Identité</b>
    chat_id : { $chatId }
    user_id : { $userId }
    rôles : { $roles }
    agent : { $agentName } ({ $agentId })
    dernière_trace : { $traceId }
cmd-agents-list =
    Agents disponibles :
    { $lines }

    Sélectionnez avec /agents <id>
cmd-agents-selected = ✅ Agent sélectionné : { $agentId }
cmd-agents-denied = ⛔ Vous n'êtes pas autorisé à utiliser à parler, contactez l'administrateur.
cmd-agents-denied-assistant = ⛔ Vous n'êtes pas autorisé à utiliser cet assistant, contactez l'administrateur.
agents-selected-toast = ✅ { $agentId }
agents-not-allowed-toast = ⛔ Non autorisé

# --- Verbeux ---
cmd-verbose-usage = Utilisation : /verbose on|off
cmd-verbose-state = La verbosité de diagnostic est { $state }.
cmd-verbose-set = La verbosité de diagnostic est désormais { $state }.
cmd-verbose-warning = ⚠️ Les détails de diagnostic seront visibles par tous les participants de ce chat. Les valeurs sont masquées et tronquées. Continuer ?
verbose-state-on = activée
verbose-state-off = désactivée
verbose-confirm-enable = ✅ Activer pour moi
verbose-cancel = ❌ Annuler
verbose-unchanged = Verbosité de diagnostic inchangée.
verbose-cancelled = Annulé
verbose-invalid = Demande invalide.
verbose-not-requester = Seul le demandeur peut modifier ce paramètre.
verbose-save-failed = ⚠️ Impossible d'enregistrer la préférence.
verbose-enabled-toast = Activée
verbose-disabled-toast = Désactivée

# --- Notices médias ---
media-unsupported = Ce type de message n'est pas encore pris en charge. Envoyez du texte, une voix, une image ou un sondage.
media-no-ocr = Je n'ai pas pu lire de texte sur cette image. Ajoutez une légende ou envoyez le texte directement.
media-no-transcription = Je n'ai pas pu transcrire ce message vocal. Réessayez ou envoyez du texte.
media-download-failed = ⚠️ Je n'ai pas pu télécharger ce fichier. Veuillez réessayer.

# --- Cycle d'exécution ---
run-in-progress = ⏳ Une exécution est déjà en cours. Utilisez /stop pour l'annuler.
run-state-unavailable = ⚠️ Stockage d'état indisponible. Veuillez réessayer plus tard.
run-denied = ⛔ Vous n'êtes pas autorisé à utiliser cet assistant.
run-choose-agent =
    Choisissez un agent avec /agents <id> :
    { $choices }
run-failed = ⚠️ Échec de l'exécution : { $message }
run-timeout = ⏱️ Délai d'exécution dépassé.
run-client-tools-unavailable = ⚠️ Les outils clients ne sont pas disponibles.
run-outbound-unsupported = ⚠️ telegram.outbound n'est plus pris en charge ; utilisez le catalogue d'outils clients.

# --- Rendu ---
renderer-interrupted = Interrompu
renderer-error = Erreur
renderer-tail = … [suite en cours]

# --- Validation humaine (HITL) ---
hitl-summary-fallback = Validation requise
hitl-approve = ✅ Approuver
hitl-reject = ❌ Refuser
hitl-approved = ✅ Approuvé
hitl-declined = ❌ Refusé
hitl-selected = ✅ { $value }
hitl-expired = ⏱️ Cette demande a expiré.
hitl-not-authorised = Non autorisé pour cette demande.
hitl-no-longer-valid = Demande n'est plus valide.
hitl-apply-failed = ⚠️ La décision n'a pas pu être appliquée.
hitl-network-error = ⚠️ Erreur réseau, réessayez.

# --- Commande langue ---
language-list =
    🌐 Langue actuelle : { $current }
    Langues disponibles : { $available }

    Changez avec /language <code>
language-set = ✅ Langue définie sur { $locale }.
language-invalid = ⛔ Langue inconnue : { $requested }. Disponibles : { $available }.
language-usage = Utilisation : /language <code>
language-save-failed = ⚠️ Impossible d'enregistrer la préférence de langue.
