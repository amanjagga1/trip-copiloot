import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const txt = r => { const t = r?.content?.find(c=>c.type==='text')?.text ?? ''; try { return JSON.parse(t); } catch { return t; } };
const tr = new StreamableHTTPClientTransport(new URL('http://localhost:3001/mcp'));
const c = new Client({name:'recreate',version:'1'}); await c.connect(tr);
const sg = txt(await c.callTool({ name:'updateTrip', arguments:{ destination:'Singapore', dates:['2026-06-20','2026-06-27'], travelers:{ adults:2, children:[{age:8}] } }}));
console.log('Singapore created:', sg.tripId, '| created:', sg.created);
const trips = txt(await c.callTool({ name:'listTrips', arguments:{} }));
console.log('Trips now visible to UI (mcp-dev-user):', trips.map(t=>`${t.destination} [${t.dates.join('→')}]`).join(', '));
