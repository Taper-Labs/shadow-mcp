# Installing shadow-mcp (for AI agents)

`shadow-mcp` is a local stdio MCP server. It runs on macOS and Windows and needs Node.js 20 or later and the Shadow app (Mac or Windows) with a Vault folder. It needs no API key, account or environment variable.

1. Add this server to the MCP client's configuration.

   On macOS:

   ```json
   {
     "mcpServers": {
       "shadow": {
         "command": "npx",
         "args": ["-y", "shadow-mcp"]
       }
     }
   }
   ```

   On Windows, start `npx` through `cmd /c` (a client cannot start `npx.cmd` directly and fails with `spawn npx ENOENT`):

   ```json
   {
     "mcpServers": {
       "shadow": {
         "command": "cmd",
         "args": ["/c", "npx", "-y", "shadow-mcp"]
       }
     }
   }
   ```

2. Check that it found the user's Vault:

   ```bash
   npx -y shadow-mcp --check
   ```

   It prints the Vault path and the number of meetings. If it prints "No Shadow Vault was found", ask the user for the folder shown in Shadow under Settings → Meeting → Vault location and add it to the arguments (in JSON, a Windows path needs doubled backslashes or forward slashes):

   ```json
   "args": ["-y", "shadow-mcp", "--vault", "/path/to/the/vault"]
   ```

   ```json
   "args": ["/c", "npx", "-y", "shadow-mcp", "--vault", "C:\\Users\\name\\Documents\\Shadow"]
   ```

3. The server exposes six read-only tools: `list_meetings`, `search_meetings`, `get_meeting`, `get_transcript`, `list_action_items`, `find_person`. Call `list_meetings` with no arguments to confirm it works.
