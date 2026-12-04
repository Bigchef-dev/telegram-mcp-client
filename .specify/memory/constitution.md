<!--
Sync Impact Report
- Version change: N/A (initial scaffold) -> 1.0.0
- Added sections:
  - Core Principles (I. Protocol-First Decoupling, II. End-to-End Identity & Zero-Trust Access,
    III. Progressive Chat Observability, IV. Human-in-the-Loop Integrity,
    V. Mastra-Centric Orchestration & A2A Interoperability)
  - Architectural & Technical Constraints
  - Development & Quality Workflow
  - Governance
- Modified principles: none (initial ratification)
- Removed sections: none
- Follow-up TODOs: None
-->

# Telegram AG-UI Gateway & Mastra A2A Platform Constitution

## Core Principles

### I. Protocol-First Decoupling
Le pont Telegram (`telegram-gateway`) MUST agir exclusivement comme un client universel du
protocole **AG-UI** et ne MUST contenir aucune logique métier ni dépendance directe aux SDK
d'agents. Toute communication entre l'interface utilisateur et le moteur agentique MUST transiter
par les événements standardisés AG-UI (`RunAgentInput` en entrée, flux SSE `BaseEvent` en sortie).

### II. End-to-End Identity & Zero-Trust Access
L'identité de l'utilisateur Telegram (`telegram_user_id`) MUST être résolue dynamiquement et
propagée de bout en bout sans privilèges globaux partagés.
- Le pont Telegram MUST signer un jeton **JWT éphémère** (TTL court) portant l'identité interne et
  les rôles de l'utilisateur pour chaque requête `POST /run`.
- Le serveur Mastra MUST filtrer dynamiquement les agents, sous-agents A2A et outils accessibles
  selon ce contexte utilisateur.
- Les serveurs **MCP** et agents distants **A2A** demeurent l'autorité finale de contrôle d'accès
  (RBAC/ABAC) sur les ressources métier.

### III. Progressive Chat Observability
Chaque interaction utilisateur MUST être transparente et traçable sans saturer le fil de discussion
Telegram.
- Un `trace_id` unique MUST être généré à l'entrée du pont Telegram et propagé dans les headers
  HTTP vers Mastra, les appels A2A et les serveurs MCP.
- Chaque tour de parole MUST piloter un **unique message évolutif** dans Telegram comportant :
  l'en-tête explicite de l'agent actif, un bloc repliable (`<blockquote expandable>`) retraçant en
  direct les appels d'outils MCP et délégations A2A (`subagentVisibility: "attributed"`), et la
  réponse streamée.

### IV. Human-in-the-Loop (HITL) Integrity
Toute action critique ou suspension d'exécution (`TOOL_CALL_*` client, état `suspended` ou
`input-required` A2A) MUST être restituée sous forme d'interactions natives Telegram
(`InlineKeyboard`).
- Les actions de validation (`callback_query`) MUST être cryptographiquement ou fonctionnellement
  restreintes au `telegram_user_id` initiateur du tour.
- La corrélation entre l'état de suspension (`toolCallId` / `taskId`), le `threadId` et le
  `message_id` Telegram MUST être persistée dans Redis afin de survivre aux redémarrages du
  service.

### V. Mastra-Centric Orchestration & A2A Interoperability
**Mastra** (`@mastra/core`, `@ag-ui/mastra`) constitue le pivot unique d'exécution et
d'orchestration agentique du système.
- L'intégration d'agents externes ou distants MUST s'appuyer sur le protocole **A2A** (`A2AAgent`)
  avec vérification des *Agent Cards* signées avant délégation.
- L'accès aux données et systèmes externes MUST passer exclusivement par des serveurs **MCP**
  standardisés.

## Architectural & Technical Constraints

- **Stack technique imposée :** TypeScript strict (Node.js 22+ ou Bun) structuré en monorepo
  (`pnpm workspaces`) séparant `apps/telegram-gateway` et `apps/mastra-server`.
- **Resilience & Quotas API :** Le rendu streaming vers Telegram MUST implémenter un mécanisme de
  *debouncing* (intervalle minimal de 300 à 500 ms) et le throttler officiel `grammY` afin de
  prévenir toute erreur `429 Too Many Requests`. L'annulation utilisateur (`/stop`) MUST interrompre
  immédiatement le flux SSE via `AbortController`.
- **Gestion d'état :** **Redis** MUST assurer le verrouillage de concurrence par conversation
  (empêchant les requêtes parallèles sur un même thread), le stockage des sessions actives et la
  persistance des états JSON Patch (`STATE_DELTA`).
- **Diagnostics intégrés :** Le bot MUST exposer une commande `/whoami` affichant l'identité
  résolue, les rôles actifs, l'agent connecté et le dernier `trace_id`.

## Development & Quality Workflow

- **Spec-Driven Development :** Aucune fonctionnalité ne MUST être implémentée sans une
  spécification validée (`spec.md`) et un plan technique (`plan.md`) vérifiant la conformité aux
  cinq principes fondamentaux.
- **Contrat & Typage :** Les schémas d'événements AG-UI, les payloads de résolution d'accès et les
  configurations d'agents MUST être validés par des schémas stricts (Zod / TypeScript) sans recours
  au type `any`.
- **Déploiement reproductible :** L'ensemble de la stack (`telegram-gateway`, `mastra-server`,
  `redis`) MUST être conteneurisé et orchestrable via Docker Compose avec injection déclarative des
  secrets et endpoints.

## Governance

- Cette constitution prévaut sur toute décision d'implémentation ad hoc, pattern de code ou choix de
  bibliothèque tierce.
- Tout amendement à un principe fondamental (notamment l'ajout d'un framework agentique hors Mastra
  ou une modification du modèle de propagation JWT) MUST faire l'objet d'une mise à jour documentée
  de ce fichier avec incrément de version sémantique (`MAJOR.MINOR.PATCH`).
- Toute revue de plan technique (`plan.md`) ou de Pull Request MUST inclure un contrôle explicite de
  conformité (*Constitution Check*) sur la propagation d'identité, le throttling Telegram et la
  traçabilité `trace_id`.

**Version**: 1.0.0 | **Ratified**: 2026-12-04 | **Last Amended**: 2026-12-04
