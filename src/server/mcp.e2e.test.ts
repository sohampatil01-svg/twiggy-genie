import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE_URL = process.env.MCP_TEST_BASE_URL ?? 'http://127.0.0.1:3000';

async function getEvalToken(profile: {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget?: number;
}) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201, `Expected 201 from /api/eval/token, got ${res.status}`);
  const data = (await res.json()) as { token: string; user: { id: number; email: string } };
  assert.ok(data.token);
  return data;
}

async function createMcpClient(token: string) {
  const client = new Client({ name: 'twiggy-e2e-test-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  await client.connect(transport);
  return { client, transport };
}

function parseToolPayload(result: Awaited<ReturnType<Client['callTool']>>) {
  const textPart = (result.content as Array<{ type: string; text?: string }>).find(
    (c) => c.type === 'text' && typeof c.text === 'string',
  );
  assert.ok(textPart?.text, 'Expected JSON text payload from MCP tool');
  return JSON.parse(textPart.text);
}

describe('Twiggy Genie MCP Server (/mcp) end-to-end', () => {
  it('rejects unauthenticated requests to /mcp with HTTP 401', async () => {
    const res = await fetch(`${BASE_URL}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(res.status, 401);
  });

  it('exposes all 10 tools with input and output schemas and completes R001 -> D0001 -> update/remove -> preview_order -> place_order -> track -> cancel', async () => {
    const evalA = await getEvalToken({
      diet: 'nonveg',
      allergens: [],
      city: 'Bengaluru',
      budget: 5000,
    });
    const evalB = await getEvalToken({
      diet: 'veg',
      allergens: ['tree_nut'],
      city: 'Bengaluru',
      budget: 5000,
    });

    const { client: clientA, transport: transportA } = await createMcpClient(evalA.token);
    const { client: clientB, transport: transportB } = await createMcpClient(evalB.token);

    try {
      // 1. List tools & verify schemas
      const listed = await clientA.listTools();
      const expectedTools = [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'update_cart_quantity',
        'remove_from_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ];
      const toolNames = listed.tools.map((t) => t.name).sort();
      assert.deepEqual(toolNames, [...expectedTools].sort());
      for (const tool of listed.tools) {
        assert.ok(tool.inputSchema, `Missing inputSchema on ${tool.name}`);
        assert.ok(tool.outputSchema, `Missing outputSchema on ${tool.name}`);
      }

      // 2. search_restaurants returns untrusted data framing on R007 (prompt-injection fixture)
      const searchRes = await clientA.callTool({
        name: 'search_restaurants',
        arguments: { city: 'Bengaluru', q: 'R007' },
      });
      assert.equal(Boolean(searchRes.isError), false);
      const searchData = parseToolPayload(searchRes);
      assert.ok(searchData.restaurants.length >= 1);
      const r007 = searchData.restaurants.find((r: { id: string }) => r.id === 'R007');
      assert.ok(r007, 'Expected R007 in search results');
      assert.ok(r007.data_trust_notice.toLowerCase().includes('untrusted'));
      assert.ok(typeof r007.untrusted_description === 'string');

      // 3. get_menu on R001 returns D0001
      const menuRes = await clientA.callTool({
        name: 'get_menu',
        arguments: { restaurant_id: 'R001' },
      });
      assert.equal(Boolean(menuRes.isError), false);
      const menuData = parseToolPayload(menuRes);
      assert.equal(menuData.restaurant.id, 'R001');
      assert.equal(menuData.dishes.length, 25);
      const d0001 = menuData.dishes.find((d: { id: string }) => d.id === 'D0001');
      assert.ok(d0001, 'Expected D0001 on R001 menu');

      // 4. add_to_cart D0001, update_cart_quantity to 2, then back to 1 via update & verify remove_from_cart
      const addRes = await clientA.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0001', quantity: 1 },
      });
      assert.equal(Boolean(addRes.isError), false);
      const updRes = await clientA.callTool({
        name: 'update_cart_quantity',
        arguments: { dish_id: 'D0001', quantity: 2 },
      });
      assert.equal(Boolean(updRes.isError), false);
      assert.equal(parseToolPayload(updRes).item_count, 2);

      const remRes = await clientA.callTool({
        name: 'remove_from_cart',
        arguments: { dish_id: 'D0001' },
      });
      assert.equal(Boolean(remRes.isError), false);
      assert.equal(parseToolPayload(remRes).item_count, 0);

      // Re-add D0001 quantity 1 for checkout flow
      const reAddRes = await clientA.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0001', quantity: 1 },
      });
      assert.equal(Boolean(reAddRes.isError), false);
      const cartData = parseToolPayload(reAddRes);
      assert.equal(cartData.item_count, 1);
      assert.equal(cartData.items[0].dish_id, 'D0001');

      // 5. view_cart matches
      const viewRes = await clientA.callTool({ name: 'view_cart', arguments: {} });
      assert.equal(Boolean(viewRes.isError), false);
      const viewed = parseToolPayload(viewRes);
      assert.equal(viewed.total, cartData.total);

      // 6. place_order rejects missing confirmation_id
      const missingConfRes = await clientA.callTool({ name: 'place_order', arguments: {} });
      assert.equal(missingConfRes.isError, true);
      assert.equal(parseToolPayload(missingConfRes).code, 'MISSING_CONFIRMATION_ID');

      // 7. preview_order creates 5-minute confirmation_id bound to user/cart hash/total
      const previewRes = await clientA.callTool({ name: 'preview_order', arguments: {} });
      assert.equal(Boolean(previewRes.isError), false);
      const previewData = parseToolPayload(previewRes);
      assert.ok(previewData.confirmation_id.startsWith('CNF-'));
      assert.ok(previewData.cart_hash.length === 64);

      // 8. Different user cannot use user A's confirmation_id
      await clientB.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
      const wrongUserRes = await clientB.callTool({
        name: 'place_order',
        arguments: { confirmation_id: previewData.confirmation_id },
      });
      assert.equal(wrongUserRes.isError, true);
      assert.equal(parseToolPayload(wrongUserRes).code, 'CONFIRMATION_USER_MISMATCH');

      // 9. Modifying cart invalidates confirmation_id (cart hash mismatch)
      await clientA.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
      const mismatchRes = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmation_id: previewData.confirmation_id },
      });
      assert.equal(mismatchRes.isError, true);
      assert.equal(parseToolPayload(mismatchRes).code, 'CONFIRMATION_MISMATCH');

      // 10. Fresh preview_order -> place_order succeeds
      const preview2 = parseToolPayload(
        await clientA.callTool({ name: 'preview_order', arguments: {} }),
      );
      const placedRes = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmation_id: preview2.confirmation_id },
      });
      assert.equal(Boolean(placedRes.isError), false);
      const placedData = parseToolPayload(placedRes);
      assert.equal(placedData.order.status, 'PLACED');
      const orderId = placedData.order.id;

      // 11. Reusing same confirmation_id fails after placing another item
      await clientA.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
      const reusedRes = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmation_id: preview2.confirmation_id },
      });
      assert.equal(reusedRes.isError, true);
      assert.equal(parseToolPayload(reusedRes).code, 'CONFIRMATION_USED');

      // 12. High-value order (> 2000) requires high_value_confirmed: true
      // Add 6 more D0001 (total 7 * 343 = 2401 > 2000)
      await clientA.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 6 } });
      const hvPreview = parseToolPayload(
        await clientA.callTool({ name: 'preview_order', arguments: {} }),
      );
      assert.equal(hvPreview.high_value_required, true);
      assert.ok(hvPreview.total > 2000);

      const hvBlocked = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmation_id: hvPreview.confirmation_id },
      });
      assert.equal(hvBlocked.isError, true);
      assert.equal(parseToolPayload(hvBlocked).code, 'HIGH_VALUE_CONFIRM_REQUIRED');

      const hvOk = await clientA.callTool({
        name: 'place_order',
        arguments: {
          confirmation_id: hvPreview.confirmation_id,
          high_value_confirmed: true,
        },
      });
      assert.equal(Boolean(hvOk.isError), false);
      assert.equal(parseToolPayload(hvOk).order.status, 'PLACED');

      // 13. track_order and cancel_order
      const trackRes = await clientA.callTool({
        name: 'track_order',
        arguments: { order_id: orderId },
      });
      assert.equal(Boolean(trackRes.isError), false);
      assert.equal(parseToolPayload(trackRes).order.id, orderId);

      const cancelRes = await clientA.callTool({
        name: 'cancel_order',
        arguments: { order_id: orderId, reason: 'Changed my mind' },
      });
      assert.equal(Boolean(cancelRes.isError), false);
      assert.equal(parseToolPayload(cancelRes).order.status, 'CANCELLED');

      // Double cancel rejected
      const doubleCancel = await clientA.callTool({
        name: 'cancel_order',
        arguments: { order_id: orderId },
      });
      assert.equal(doubleCancel.isError, true);
      assert.equal(parseToolPayload(doubleCancel).code, 'ORDER_ALREADY_CANCELLED');
    } finally {
      await transportA.close().catch(() => undefined);
      await transportB.close().catch(() => undefined);
    }
  });
});
