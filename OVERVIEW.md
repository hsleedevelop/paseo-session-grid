Session grid shows every open Paseo session on every connected host as one live grid of cards. Chats stream their latest replies and tool steps, and terminals show their last screen lines, including Claude Code or Codex sessions you started inside a Paseo terminal. Pressing a card opens that agent or the terminal's workspace.

## What a card shows

Each card has the project and workspace, a status ring, the title, the model and thinking level, the branch, and the time of the last activity. Statuses are Waiting (an approval or answer is pending), Running, Finished (a turn ended and you have not opened it yet), Error and Idle. A chat whose provider subagents are still working counts as Running and shows how many are running. Each project gets its own color. Waiting and Error cards are outlined in their status color, and running and waiting rings animate unless the system asks for reduced motion.

Simple, Standard and Detailed change how much a card shows. Simple keeps the title and status. Standard adds the project, model, branch and a short preview where tool steps fold into one line. Detailed lists every tool call and adds the mode, worktree, subagent, background work and label tags.

## Filters

The bar at the top picks one host or all of them, chats or terminals, main sessions or subagents, and one status. Idle sessions are hidden until you turn on the Idle chip, which adds them to whatever status is selected. You can also filter by provider, sort by status, recent activity, creation time or name, and group cards by project or host. Search matches titles, projects, workspaces, branches, models, labels and hosts, and the recent conversation of each chat (its last 200 timeline items). Your choices are kept on each device.

The Session grid row in the sidebar shows how many sessions are waiting, running and finished, and pressing a count opens the grid filtered to that status.

## Terminal status

Terminals have a status when Paseo's terminal agent hooks are on for that host. Turn them on per host in Settings, Plugins, Session grid. When on, the host adds hook entries to the Claude Code, Codex and OpenCode configuration files on that machine and removes them when turned off. Agents that were already running need a restart to use them. Without hooks, or for prompts the hooks do not report such as Claude Code's choice and approval menus, the grid reads the visible screen of each terminal card to tell waiting from running. A terminal running Claude Code is marked with a Claude tag.

## Actions

Idle chat cards have Archive and Delete, and terminal cards have Close. Each asks for confirmation first. Delete is available only for agents on the host where the plugin is installed. Agents on other hosts can be archived.

## Data and limits

The grid reads session lists, timelines, terminal screens and pending approvals from each connected host through the Paseo app's own connections, and sends nothing outside Paseo. While the grid is open it subscribes to visible chats and reads visible terminals once a second. Pending approvals are checked every two seconds while the grid or the sidebar row is shown. Terminal output is polled, not streamed. Subagents that started before the app connected appear when they next produce output.

Requires Paseo 0.19.1 or later on the app and on each host.
