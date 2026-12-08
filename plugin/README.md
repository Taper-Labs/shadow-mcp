# Shadow Meetings

Gives Claude read-only access to the meetings [Shadow](https://www.shadow.do) saves as Markdown on your computer. Shadow is a meeting-notes app for Mac and Windows; you need it installed, with at least one recorded meeting.

## What you can ask

- "What did I promise Acme in our calls since January?"
- "Find the meeting where we talked about the pricing change and quote what was said."
- "List my open action items from last week's meetings."
- "When did I last meet Dana, and what did we decide?"

## Tools

| Tool | What it does |
| --- | --- |
| `list_meetings` | Lists meetings, newest first, by date range or attendee |
| `search_meetings` | Finds meetings by words in titles, notes and transcripts |
| `get_meeting` | Reads one meeting: details, attendees and notes |
| `get_transcript` | Reads a meeting's transcript, with speakers and times |
| `list_action_items` | Collects the Action Items sections of meeting notes |
| `find_person` | Finds a person and the meetings they attended |

## What this plugin runs, sends and fetches

- It starts one local MCP server with `npx -y shadow-mcp@0.1.0`. The first start downloads that exact version of the `shadow-mcp` package from the npm registry. Source: <https://github.com/Taper-Labs/shadow-mcp>.
- The server reads Markdown files in your Shadow Vault folder (`Meetings/`, `People/` and `SHADOW.md`). It never writes, renames or deletes anything.
- The server makes no network requests and has no telemetry. It needs no account or API key.
- What Claude reads through these tools becomes part of your conversation, like any other text you give Claude.

## Setup

The plugin looks for your Vault in Shadow's default location (`Shadow` in your Documents folder; on Windows also a Documents folder OneDrive backs up, and `%APPDATA%\Shadow\User Data\Vault`). If you chose another folder in Shadow under Settings → Meeting → Vault location, set that folder as the plugin's "Shadow Vault folder" option.

Requires macOS or Windows, the Shadow app, and Node.js 20 or later.

On native Windows, Claude Code needs `npx` started through `cmd /c`, which this plugin's server entry does not do. If the server does not start there (`/mcp` shows it failed), add it directly instead:

```powershell
claude mcp add shadow -- cmd /c npx -y shadow-mcp@0.1.0
```

## License

[MIT](LICENSE)
