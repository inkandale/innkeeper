# Personas and user stories

Who Innkeeper is for, and what each of them needs from it. Check a change
against these before building it: if no story asks for it, ask whether it
solves a real problem.

A server has one **owner**. The first four personas are the same owner in
different situations, not roles with different permissions; most owners are
two or three of them. The fifth writes plugins and may never run a server.

"Served by" names the feature that meets a story. A story Innkeeper doesn't
meet yet says **Not yet** and names its Kaneo ticket; replace it with the
feature when the ticket ships.

| Persona | In one line | Lives in |
|---|---|---|
| [Roleplayer](#roleplayer) | Chats in more than one app and wants the same cards everywhere | Sync, Changes |
| [Collector](#collector) | Holds thousands of cards, many of them junk or copies | Cards, Rules, Tags |
| [Card author](#card-author) | Writes and reworks cards, often with AI | Forge, variants |
| [Self-hoster](#self-hoster) | Runs the server and keeps it healthy | Settings, CLI |
| [Plugin author](#plugin-author) | Adds an app, site, or AI tool to Innkeeper | `protocol/` |

## Roleplayer

Uses SillyTavern on the desktop and Lumiverse on the phone, or two
SillyTavern servers. Has edited the same card in both, so the copies have
drifted. Wants to fix a typo once and not think about it again. Not
technical beyond installing a Docker app.

| As a roleplayer, I want to | So that | Served by |
|---|---|---|
| line my apps' existing cards up against my library on first run | I start from what I have, not from scratch | Sync ([reconcile](superpowers/specs/2026-10-05-reconcile-design.md)) |
| edit a card once and have every app get it | the copies stop drifting | Autosync, push |
| keep edits I made inside an app | chatting doesn't lose my changes | App-only edits pulled by Sync |
| choose what to keep when both sides changed | nothing is overwritten without my say | Changes queue, review diff |
| paste a chub.ai link and get the card | adding a card takes one step | `url-import` |
| hear when a card's author updates it | I get their fixes without checking by hand | Source updates |
| undo any edit | trying something is safe | Revisions, restore |
| sync with whichever app I chat in, such as Marinara or Talemate | I'm not limited to SillyTavern and Lumiverse | **Not yet** (INN-94, INN-135) |

## Collector

Has imported an archive, such as a chub.ai takeout, or years of downloads.
Most cards are duplicates, low effort, or in a language they don't read.
Knows the mood they want, not the card's name.

| As a collector, I want to | So that | Served by |
|---|---|---|
| keep an archive apart from the cards I use | the archive doesn't bury my library | Libraries |
| hide copies of the same card without deleting them | search shows each card once and I can change my mind | Hiding duplicates |
| sort out junk cheaply before any model sees it | I don't pay to score thousands of bad cards | `card-lint`, enrich order |
| keep junk out as new cards arrive | the cleanup doesn't go stale | Rules |
| filter by score, tag, language, and source | I can find the good cards in a big library | Filter sidebar, browse sections |
| treat `Sci-Fi`, `sci fi`, and `scifi` as one tag | tag filters catch every card | **Not yet** (INN-130) |
| get tags suggested for cards that have few or none | tag filters and rules don't miss them | **Not yet** (INN-136) |
| find cards like one I already enjoy | I find new cards I'll like | Similar, related, semantic search |
| describe what I want and get a shortlist | I don't have to know the card's name | AI Assistant |
| delete for good what I'll never use | the database stops growing | Purge, Maintenance |

## Card author

Writes original cards or reworks other people's: an NSFW rewrite, another
scenario, a tighter version. Uses AI to draft and critique but wants the
final say on every field.

| As a card author, I want to | So that | Served by |
|---|---|---|
| draft a card from a concept | I start from something, not a blank page | Forge generate |
| rework a whole card from one instruction, or by talking it through | big changes don't mean editing every field | Reforge, AI Assistant |
| review each AI change field by field | the AI never writes into my card unseen | Forge proposals |
| get a card scored, with findings | I know what to improve | forge-ai evaluate |
| keep a rewrite linked to its original | my versions stay grouped | Variants |
| bring my own API key or a local model | I choose what runs my prompts and what it costs | `ai` plugin |
| publish a card to chub.ai or Illarin, and update it there when I edit it | sharing a card doesn't mean exporting and uploading by hand | **Not yet** (INN-95, INN-98) |

## Self-hoster

Runs Innkeeper on a home server, NAS, or Kubernetes cluster, usually for
themselves. Comfortable with Docker and a shell. Wants it to install
quickly, upgrade safely, and not lose data.

| As a self-hoster, I want to | So that | Served by |
|---|---|---|
| start it with one Compose file and claim it in the browser | setup doesn't need a hand-hashed password | Claim, setup wizard |
| manage it as code | my deployment is reproducible | Config, Kubernetes ([running](running.md)) |
| back up on a schedule and restore | a bad disk or upgrade doesn't cost me my library | Backups |
| see what each plugin is doing and turn one off | I can tell what's broken without deleting setup | Plugin status, disable |
| see how long jobs take and what they changed | I can spot a slow or stuck job | Jobs page, job metrics |
| let Claude or a script work on my library with limited access | I can automate without handing over everything | MCP, `ink`, access tiers |

## Plugin author

Writes a plugin for an app, catalog site, or AI tool that Innkeeper doesn't
support yet. Knows Go or another language; doesn't want to learn or change
core.

| As a plugin author, I want to | So that | Served by |
|---|---|---|
| add an app or site without any change to core | I don't wait on a core release | [Plugin protocol](protocol.md) |
| call another plugin's AI connection | my plugin doesn't need its own provider setup | `ai` capability, `uses` |
| show my own panel in the web UI | my plugin can have a UI beyond settings | `ui` capability |
| know which core versions my plugin runs on | an update never breaks an older server | Protocol version |
| test my plugin against a real provider | a contract break shows up in my tests | Contract check |
| keep a token my service rotates on every use, encrypted like other secrets | I don't store credentials in plain text in my own tables | **Not yet** (INN-137) |
