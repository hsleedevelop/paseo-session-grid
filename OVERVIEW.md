Session grid shows every open Paseo session on every connected host as one live grid of cards. Chats stream their latest replies and tool steps, and terminals show their last screen lines, including Claude Code or Codex sessions you started inside a Paseo terminal. Pressing a card opens that agent or the terminal's workspace.

## What a card shows

Each card has the project and workspace, a status ring, the title, the model and thinking level, the branch, and the time of the last activity. Statuses are Waiting (an approval or answer is pending), Running, Finished (a turn ended and you have not opened it yet), Error and Idle. A chat whose provider subagents are still working counts as Running and shows how many are running. Each project gets its own color. Waiting and Error cards are outlined in their status color, and running and waiting rings animate unless the system asks for reduced motion.

Simple, Standard and Detailed change how much a card shows. Simple keeps the title and status. Standard adds the project, model, branch and a short preview where tool steps fold into one line. Detailed lists every tool call and adds the mode, worktree, subagent, background work and label tags.

A running session that has produced no output for 10 minutes is marked **No output for 10m** with the tool that is still running, because a long build is silent too. Sessions with running subagents or background work are not marked. Change the time or turn it off in Settings, Plugins, Session grid.

## Prompt cache time

Claude sessions show how long their prompt cache still lasts and how many tokens it holds, such as `7m · 380K`, next to a snowflake: on cards in the grid and the pinboard in every density, and after the title in the timeline. It turns yellow when less than a fifth of the cache's lifetime is left, and goes away once the cache has expired.

**Cache time** in the grid, the pinboard and the timeline sorts by it: press once for the least time left first, again for the most, and a third time for **most to lose**, which puts the caches about to expire first and the largest first among them. Once more turns it off. Sessions without a live cache follow in the order the list had, whichever you choose. The timeline puts the live ones in a group above the days. The choice is kept on each device, separately for each of the three.

Press `Mod+Shift+,` or choose **Open next session with an expiring cache** in the Command Center to open the session whose cache expires next, on any connected host. Press again for the one after it; after the last it starts over. Running sessions, subagents and background sessions are skipped.

The times come from the hs-dev Claude Code mod, which writes them on the machine a session runs on. Without it there is no time and no button. For sessions on another host, that host needs the mod and version 1.11 or later of this plugin, and 1.12 or later for the size. The size is the token count of the last request in the session's Claude transcript; nothing else in it is used or stored. It is missing right after a compaction, until the next request.

## Answering from the grid

A card that waits for a tool approval has **Deny** and **Allow** when it is a short command that the card shows whole, and **Review** when it does not; Review shows the full request first. A card that waits for a choice question has **Answer**. This works for sessions on every connected host. Plans and mode changes are answered in the session, because allowing them also changes how the agent runs.

**Open next waiting session** (Cmd+Shift+. on macOS, Ctrl+Shift+. elsewhere) opens the session that has waited longest on any connected host, and the next one each time you press it. It is also in the Command Center and on the grid as **Next waiting**. Change the keys in Settings, Shortcuts. Background sessions have no card, but one that waits for an approval is counted and opened too.

## Questions in plain sentences

A session also waits when its last reply asks you something in plain sentences, not only when it shows an approval or answer buttons. Its card says **Awaiting reply** until you send a message. Paseo's own lists do not change.

This needs a TypeSafe API key in the environment of the Paseo daemon, as `TYPESAFE_API_KEY`. With the key, the end of each finished turn's last message, at most 1,500 characters, is sent to TypeSafe (`api.typesafe.ai`), whose Jev model says whether it needs an answer. Turns of background sessions are not sent. The host keeps which sessions wait and since when, not the text. Without the key nothing is sent, and when TypeSafe does not answer within 3 seconds, only approvals and answer buttons count as waiting. Each host judges its own sessions, so each needs the key and version 1.18 or later of the plugin. The model can be wrong: a session marked by mistake stays marked until its next turn.

When a script of yours tells a session about others that wait, the reply passes on their questions. So a reply to a prompt that is one line followed by a list in which every item links another session, as `[title](paseo://h/…/agent/…)`, is neither sent nor marked. Those sessions wait themselves.

## Filters

The bar at the top picks one host or all of them, chats or terminals, main sessions or subagents, and one status. The Idle and Closed chips each add sessions to the selected status and start off. Closed shows saved conversations whose runtime has stopped. A closed conversation with an unread completion still appears under Finished. You can also filter by provider, sort by status, recent activity, creation time or name, and group cards by project or host. Search matches titles, projects, workspaces, branches, models, labels and hosts, and the recent conversation of each chat (its last 200 timeline items). Your choices are kept on each device.

The Session grid row in the sidebar shows how many sessions are waiting, running and finished, and pressing a count opens the grid filtered to that status.

## Session timeline

The grid's **Timeline** chip or **Open session timeline** in the Command Center lists every stored session on every connected host, archived ones included, newest first with a header for each day. A session appears once, at the time of its last prompt, or its creation when it was never prompted; a session that began on an earlier day shows its start date. The dot has the color of the session's status, as in the grid: gray when nothing is going on, and hollow when it is archived. It turns while the session runs and pulses while it waits for you, and any status other than open is also named right after the title. The project name has the project's color, followed by the workspace name when it adds something to the project and title. Sessions of a project you removed from Paseo stay in the list when the plugin has seen them before and runs on their host; Paseo itself can no longer open them.

The calendar shows how many sessions fall on each day, and choosing a day shows only that day. You can also filter by today, 7 days or 30 days, host, project, provider, main sessions or subagents, and by archived, not archived or **Needs attention** (waiting for you, failed, or finished and not opened yet). Background sessions are hidden until you turn them on. Search matches titles, projects, workspaces, branches, models, labels and hosts, not the conversation. Projects are listed by their latest session, most recent first. Every count reflects the other filters. Filters are kept on each device; the chosen day and the search are not.

Choosing a session opens it. When its workspace is archived too, Paseo asks to unarchive the workspace first. Statuses are live, as in the grid. The list is read again when a session starts, stops, needs attention, appears or is archived, when you return to the app and when you press **Refresh**. A host that loses its connection keeps its last list, marked as not connected.

## Projects

The grid's **Projects** chip or **Open session projects** in the Command Center shows one card per project across the connected hosts. A card has the time of the project's last prompt, how many of its sessions are waiting, failed, running or unread, its three most recent workspaces, and its number of sessions and open workspaces. Projects that need attention come first, then the most recently used; you can also sort by recent use, name or number of sessions. Filter by host, by the time of the last prompt (today, 7 days or 30 days), and by projects that need attention, have a running session or have a session that is not archived. The status filter, the period and the order are kept on each device. Without a search or filter, projects without a session in the last 30 days are folded under **Older projects**. Search matches project names and the titles, workspaces and branches of their sessions.

Choosing a card opens the timeline with only that project, replacing the filters the timeline had. Projects with the same name share a card, also across hosts, as in the timeline. Background sessions are not counted, and a project without any session has no card.

**Open Panorama** on a card shows that project on one page with three tabs. It is there when one of the project's open sessions has a note, which is what the dashboard reads too, or when the project has one of the documents below.

- **Snapshot** opens first and shows where the work stands. At the top is the first thing you can do, and below it one line per piece of work: whose turn it is, which merge request has a conflict, and with an arrow what can follow. Choosing a box opens its session. Sessions are matched by repository, so work on the project's merge request from another folder is included.
- **Blueprint** shows why the project exists, its goals, what success looks like and what it leaves out, from `docs/intent.md`, and the five latest decisions with their reasons, from `docs/decisions.md`, `docs/adr/` and `adr/`.
- **Roadmap** shows the stages of `docs/roadmap.md` in order, the one you are in, what ends each, and its progress, counted from the checkboxes of the plans it names. It links the sources the roadmap names. **Needs review** appears once the roadmap was last confirmed more than 30 days ago.

Without those documents there is **Create Panorama**. It starts a session in the project's own folder, with the provider and model of the project's latest session and the provider's default permission mode, and asks it to draft the missing ones from your README, specs, plans and decisions, to leave what it cannot find empty and to ask you. It is told not to change a document that exists, and to keep the drafts out of Git unless you say the repository is yours. The page says **Draft** until you confirm the drafts in that session. When a connected host has not been read yet, it names that host and asks for a second press, since the documents can be there.

When several hosts have the repository, the one with the documents is shown, and among those the one with the newest commit. Each host's plugin reads the documents from the project's folder on that host, every 15 seconds while a Panorama or the project cards are open, and sends the text that is shown to your app. They are not stored on another host. A document over 200 KB is named instead of shown, and a plan is read only when it is a Markdown file inside the project.

## Pinboard

Pin a session to keep it at hand on its own board. Cards in the grid, rows in the timeline and the **More sessions** rows in the lobby have a pin button. In Rooms and Floors, point at a character to show its pin, or hold the character; on a phone, hold it. A pinned character has 📌 before its name.

In a chat, the pin button above the composer pins it, and its pin is filled while the chat is on the board. **Pin or unpin this session** in the Command Center does the same for the chat or terminal you are in. In Paseo's sidebar, a blue pin with a number under a workspace's title counts its pinned sessions, without archived ones. It only shows the count; the sidebar's **Show** menu can hide it. The button, the command and the count work for sessions on hosts that have this plugin.

The **Pinboard** chip or **Open session pinboard** in the Command Center shows the pinned chats and terminals of every host as the grid's cards, latest pin first, in the density the grid has. The board has its own filters, separate from the grid's: host, chats or terminals, status and project, with a search over titles, projects, workspaces, branches, models, labels and hosts. Sort by latest pin, status, last prompt or name; terminals have no prompt, so they come last by last prompt. The filters and the order are kept on each device, and the search is not. Archived sessions, and sessions of a host that lost its connection, stay as a card without a preview. A deleted session or closed terminal leaves the board.

Each host keeps the pins of its own sessions, so every device connected to it shows the same ones, and a change shows on the others right away. While a host is disconnected its pins cannot be changed. Pins for a host without this plugin, or with a version before 1.15, stay on the device; once the host has it, they move there. They are separate from the workspace pins in Paseo's sidebar.

## Dashboard

The dashboard puts the open sessions of every connected host in the order to deal with them. It is in Korean, and its **Dashboard** chip appears once a connected host has a notes file. **Open session dashboard** in the Command Center opens it too.

1. Before the cache is lost: sessions that failed, then to-dos with a live prompt cache in the **most to lose** order.
2. Not finished yet: to-dos that only need an answer, those where you have something to do first, sessions that wait for someone else, and to-dos left alone for two days. Important ones, pinned sessions and the latest come first. **By project** groups them by project instead.
3. Ready to close.

Work with a session that waits for your approval or answer comes first of all, under **승인·답변 대기**, which shows only while there is some. The sessions that are running are between it and these. Each shows what it is doing right now and when it was last prompted, and pressing it opens the session. Those without a note yet are below. These parts collapse from their title. A session its note calls by another name has its own title under it, and one the grid marks **Closed** has the same mark here. Each session that is not running shows when it last replied, after an incoming arrow, with the date unless that was today. On the same line a red flag marks an important session, a green envelope one with an unread reply, and a yellow page with a clock one whose note is old.

**승인·답변 대기** and the first two show one card for each piece of work, or with **Show list** the same threads as rows. Sessions on the same open change request share a card in the order they can go on: the ones with something left to do, those that wait for them, and those whose work another session took over or that are finished. A card also names the work elsewhere that can start once it is done, and the work that holds up most sessions comes first. Each session has what is left to do and whether its folder is committed, pushed, merged and still needed as a worktree. A change request opens in the browser. Sections and groups collapse from their title, one button collapses every section, or expands them when all are collapsed, and each device remembers which. Pressing a long note shows it whole.

A suggested answer has two buttons: **바로 보내기** sends it as it stands, and **입력창에 넣고 열기** puts it in the session's composer, after anything already typed there, and opens the session. The second needs this version of the plugin on the session's host; otherwise the answer is copied. Choose several cards to edit and send their answers together, or several finished sessions to ask one session of yours to tidy up and archive them. The plugin itself deletes nothing.

The sessions you asked to tidy up move to **정리 중** and cannot be chosen again there. Each leaves the dashboard once it is archived. What the tidying session leaves open goes back to **닫을 것** a few seconds after its turn ends, or after an hour when its end cannot be seen. This is kept in the app you asked from, until it reloads.

Search covers names, notes, projects, branches and change requests, and every word has to match. Filter by host, project, unread, important, pinned, uncommitted, not pushed or merged, and closed; the last six show only while they find something. **Closed** opens every section while it is on, and adds the closed subagents and hidden sessions the dashboard leaves out otherwise, so it counts the same sessions as in the grid. A card stays whole when one of its sessions matches.

The plugin does not write the notes. It reads `plugin-data/grid-view/notes.json` in the Paseo home of each host, which a script or an agent of yours keeps, and shows a change within a few seconds. Statuses, unread marks and prompt cache times are live, as in the grid. When a session went on after its note was written, the note is marked as old and its answer is taken away.

## Lobby floors

Open **Show Lobby → Rooms** for one quarter-view pixel office per project, using the same Agent Lab art and palette as Floors. Workspaces and branches sharing the same SDK project ref share a room; projects with the same name or on different hosts stay separate. Each agent keeps its desk when its status or the current search/filter changes. Sessions without workspace metadata remain in a temporary workspace room until metadata arrives. Choose a desk to open its session. Six desks fit in each room; **More sessions** keeps additional sessions accessible. Two rooms fit on each row. In Rooms and Floors, characters type, shift or nod in place, following the system’s reduced motion setting.

Open **Show Lobby → Floors** to see Agent Lab, with one floor per connected host. The project chips show all sessions or a single project while keeping the floor layout in place. Running, Waiting, and Error sessions use Studio or Focus Area. Finished sessions appear in Coffee Bar or Lounge, and Idle sessions appear in Lounge or Quiet Room. **More sessions** lists sessions that do not fit in the scene. Each character shows its session name above it, and Running, Waiting and Error sessions add what they are doing: the latest tool call or message, the approval being asked for, or the error. Choose a character or list row to open its session.

Floors and their project Rooms share a host style: Lab, wine-walled Retro or brass-walled Hotel. Styles use saved host IDs and do not change when filtering hosts, selecting a project or switching views. Up to three hosts receive distinct styles; additional hosts reuse the palette pool. Selecting a project keeps its existing Floor seats and fills seats vacated by other projects before using **More sessions**. Search and status filters keep dimming sessions in place.

The grid remembers on each device whether you last had the grid, Rooms, Floors, the projects, the timeline or the pinboard open.

The sprite art uses the [agent-lobby pixel renderer](https://github.com/linhmh8/agent-lobby/tree/411692e3b61dcd5d4c182279769e6e4d0776ec97/client/pixel).

## Session stats

The grid's **Stats** chip or **Open session stats** in the Command Center shows usage on the host the plugin is installed on, for today, 7 days or 30 days. It shows sessions and prompts per day colored by project (choose a day to list its sessions and open one), tokens, API-equivalent cost, approval wait time, cache hit rate, the most used skills and MCP servers (expand a server for its tools), tools that fail or are canceled most (5 or more calls), the model mix and per-project totals. Each total shows its change from the previous period of the same length once that period is fully recorded. The day chart and the model mix switch between prompts, tokens and cost; token and cost model shares use the model each turn ran on. **Heavy sessions** lists the sessions that used the most tokens, **Approvals by tool** shows which tools' approval requests kept agents waiting and how often they were allowed, and **Turn outcomes** shows how many turns completed, were canceled or failed, per model with 5 or more turns. **Allow rule suggestions** lists Claude Code permission rules for commands and MCP tools that were allowed 3 or more times and that you never denied, with a button to copy each into your own `settings.json`; it covers all recorded approvals, never changes your settings, and leaves out shells, interpreters and other commands known to run arbitrary code or destroy data. Review a rule before adding it, since it allows every command that starts that way. **Missed cache** shows how many tokens Claude sessions sent again because they were continued after their prompt cache had expired, per project, with how long the typical one had been left. Prompts right after a compaction or a change of model are not counted, nor are caches that were gone before they expired, since coming back sooner would not have helped. Paseo's own sidebar and progress tool calls are left out of the MCP list unless you turn on **Paseo bookkeeping**.

Sessions, skills and tool calls are read from the saved timelines of every chat on that host, so they cover as far back as those timelines go. Missed cache is read from the Claude transcripts of those chats, also back as far as they go; what was found is kept when Claude Code deletes a transcript. Tokens, cost, approval waits and turn outcomes are recorded from the moment the plugin first runs, and only providers that report them have them; approvals record their tool and answer from 1.3 on. Cost is the provider's API-equivalent figure, not what a subscription charges. Only names, IDs, statuses, times and token counts are stored, under `plugin-data/grid-view` in the Paseo home; tool input, output and prompt text are never stored. Allow rule suggestions read the approved commands from the saved timelines when you open Stats and keep them in memory only. Other hosts are not included.

## Terminal status

Terminals have a status when Paseo's terminal agent hooks are on for that host. Turn them on per host in Settings, Plugins, Session grid. When on, the host adds hook entries to the Claude Code, Codex and OpenCode configuration files on that machine and removes them when turned off. Agents that were already running need a restart to use them. Without hooks, or for prompts the hooks do not report such as Claude Code's choice and approval menus, the grid reads the visible screen of each terminal card to tell waiting from running. A terminal running Claude Code is marked with a Claude tag.

## Actions

On desktop and in browsers, every card has a locate button that scrolls Paseo's sidebar to the card's workspace and flashes its row while the grid stays open. It opens a closed sidebar, a folded group or "Show more" when the row is inside one. When the sidebar's host filter leaves out the card's host, the button adds that host to the filter and says so; it stays there until you remove it. Project and label filters are not changed. It works with the default sidebar view.

Idle chat cards have Archive and Delete, and terminal cards have Close. Each asks for confirmation first. Delete is available only for agents on the host where the plugin is installed. Agents on other hosts can be archived.

## Data and limits

The grid reads session lists, timelines, terminal screens and pending approvals from each connected host through the Paseo app's own connections, and sends nothing outside Paseo. While the grid is open it subscribes to visible chats with live runtimes, fetches closed chat previews from the saved timeline and reads visible terminals once a second. Pending approvals are checked every two seconds while the grid or the sidebar row is shown. The timeline reads the full session list of each connected host, without conversations. Terminal output is polled, not streamed. Subagents that started before the app connected appear when they next produce output.

Requires Paseo 0.22.2 or later on the app and on each host.
