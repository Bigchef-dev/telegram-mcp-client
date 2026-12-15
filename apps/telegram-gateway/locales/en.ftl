# English (default) catalogue for the Telegram gateway.
# Message IDs are kebab-case and must not contain dots.

# --- System ---
system-unexpected-error = ❌ An unexpected error occurred. Please try again.

# --- Commands ---
cmd-start =
    👋 Welcome! Send a message to talk to the agent.
    Commands:
    /language — choose the bot language
    /stop — interrupt the current run
    /inspect [trace_id] — download a run trace
    /whoami — show identity and last trace
cmd-help =
    🤖 Available commands
    /start — welcome message
    /help — this list
    /ping — connectivity check
    /language — choose the bot language
    /memory — conversation memory info
    /memory_stats — detailed memory stats
    /clear — clear this conversation history
    /stop — interrupt the current run
    /inspect [trace_id] — download a run trace
    /whoami — show identity and last trace
    /agents — list or select an agent
    /verbose [on|off] — toggle diagnostic activity details
cmd-ping = 🏓 Pong!
cmd-memory =
    🧠 Conversation memory
    thread: { $thread }
    history depth: { $depth }
    Agent-side semantic/working memory is kept by the Mastra server (LibSQL).
cmd-memory-messages = { $count ->
    [one] messages stored: { $count }
   *[other] messages stored: { $count }
  }
cmd-memory-stats =
    📊 Memory statistics
    chat_id: { $chatId }
    user_id: { $userId }
    messages: { $count }
    history depth: { $depth }
    last message: { $last }
cmd-clear-success = ✅ Your conversation history has been cleared.
cmd-clear-success-remote = ✅ Your conversation history and agent memory have been cleared.
cmd-clear-failed = ❌ Failed to clear the conversation history.
cmd-clear-partial = ⚠️ Local history cleared, but the agent memory could not be cleared (is the Mastra server running?).
cmd-stop-stopped = ⏹️ Run stopped.
cmd-stop-none = No run in progress. Cleared any stale lock.
cmd-inspect-none = No trace available.
cmd-inspect-not-found = Trace not found or expired.
cmd-whoami = 🪪 <b>Identity</b>
    chat_id: { $chatId }
    user_id: { $userId }
    roles: { $roles }
    agent: { $agentName } ({ $agentId })
    last_trace: { $traceId }
cmd-agents-list =
    Available agents:
    { $lines }

    Select with /agents <id>
cmd-agents-selected = ✅ Agent selected: { $agentId }
cmd-agents-denied = ⛔ You are not allowed to use this agent.
cmd-agents-denied-assistant = ⛔ You are not allowed to use this assistant.
agents-selected-toast = ✅ { $agentId }
agents-not-allowed-toast = ⛔ Not allowed

# --- Verbose ---
cmd-verbose-usage = Usage: /verbose on|off
cmd-verbose-state = Diagnostic verbosity is { $state }.
cmd-verbose-set = Diagnostic verbosity is now { $state }.
cmd-verbose-warning = ⚠️ Diagnostic details will be visible to every participant in this chat. Values are masked and truncated. Continue?
verbose-state-on = on
verbose-state-off = off
verbose-confirm-enable = ✅ Enable for me
verbose-cancel = ❌ Cancel
verbose-unchanged = Diagnostic verbosity unchanged.
verbose-cancelled = Cancelled
verbose-invalid = Invalid request.
verbose-not-requester = Only the requester can change this setting.
verbose-save-failed = ⚠️ Could not save the preference.
verbose-enabled-toast = Enabled
verbose-disabled-toast = Disabled

# --- Media notices ---
media-unsupported = This message type is not supported yet. Please send text, voice, an image, or a poll.
media-no-ocr = I could not read any text from that image. Please add a caption or send the text directly.
media-no-transcription = I could not transcribe that voice message. Please try again or send text.
media-download-failed = ⚠️ I could not download that file. Please try again.

# --- Run lifecycle ---
run-in-progress = ⏳ A run is already in progress. Use /stop to cancel it.
run-state-unavailable = ⚠️ State store unavailable. Please try again later.
run-denied = ⛔ You are not allowed to use this assistant.
run-choose-agent =
    Choose an agent with /agents <id>:
    { $choices }
run-failed = ⚠️ Run failed: { $message }
run-timeout = ⏱️ Run timed out.
run-client-tools-unavailable = ⚠️ Client tools are not available.
run-outbound-unsupported = ⚠️ telegram.outbound is no longer supported; use the client-tool catalogue.

# --- Renderer ---
renderer-interrupted = Interrupted
renderer-error = Error
renderer-tail = … [streaming…]

# --- Human validation (HITL) ---
hitl-summary-fallback = Validation required
hitl-approve = ✅ Approve
hitl-reject = ❌ Reject
hitl-approved = ✅ Approved
hitl-declined = ❌ Declined
hitl-selected = ✅ { $value }
hitl-expired = ⏱️ This request expired.
hitl-not-authorised = Not authorised for this request.
hitl-no-longer-valid = Request no longer valid.
hitl-apply-failed = ⚠️ The decision could not be applied.
hitl-network-error = ⚠️ Network error, try again.

# --- Language command ---
language-list =
    🌐 Current language: { $current }
    Available languages: { $available }

    Change with /language <code>
language-set = ✅ Language set to { $locale }.
language-invalid = ⛔ Unknown language: { $requested }. Available: { $available }.
language-usage = Usage: /language <code>
language-save-failed = ⚠️ Could not save the language preference.
