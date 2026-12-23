import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { run, specs } from "./commerce.js";
import { save, Problem } from "./store.js";
import { z } from "zod";
function server(row, internal = false) {
  const m = new McpServer({ name: "twiggy", version: "1.0.0" });
  for (const [name, [description, input, outputSchema]] of Object.entries(
    specs,
  )) {
    m.registerTool(
      name,
      { description, inputSchema: z.strictObject(input), outputSchema },
      async (args) => {
        try {
          const state = structuredClone(row.state);
          const result = outputSchema.parse(run(state, name, args));
          if (
            [
              "add_to_cart",
              "preview_order",
              "place_order",
              "cancel_order",
            ].includes(name)
          ) {
            if (!internal) state.pending = null;
            await save({ ...row, state });
            row.revision++;
            row.state = state;
          }
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        } catch (e) {
          if (!(e instanceof Problem)) console.error(e.message);
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: e instanceof Problem ? e.message : "Invalid request.",
              },
            ],
          };
        }
      },
    );
  }
  return m;
}
export async function remote(req, res) {
  const m = server(req.row),
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
  res.on("close", () => m.close());
  await m.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
export async function clientFor(row) {
  const [a, b] = InMemoryTransport.createLinkedPair(),
    client = new Client({ name: "genie", version: "1.0.0" });
  await server(row, true).connect(b);
  await client.connect(a);
  return client;
}
