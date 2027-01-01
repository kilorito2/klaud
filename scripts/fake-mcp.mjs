#!/usr/bin/env node
// Servidor MCP falso para las pruebas end-to-end (JSON-RPC por stdio).
let buffer = '';
const send = (objeto) => process.stdout.write(`${JSON.stringify(objeto)}\n`);

function atender(mensaje) {
  if (mensaje.method === 'initialize') {
    send({
      jsonrpc: '2.0', id: mensaje.id,
      result: {
        protocolVersion: mensaje.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: 'falso', version: '1.0.0' },
      },
    });
  } else if (mensaje.method === 'notifications/initialized') {
    // Nada.
  } else if (mensaje.method === 'tools/list') {
    send({
      jsonrpc: '2.0', id: mensaje.id,
      result: {
        tools: [
          {
            name: 'saludar', description: 'Saluda a una persona', annotations: { readOnlyHint: true },
            inputSchema: { type: 'object', properties: { nombre: { type: 'string' } }, required: ['nombre'] },
          },
          {
            name: 'sumar', description: 'Suma dos números',
            inputSchema: {
              type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'],
            },
          },
        ],
      },
    });
  } else if (mensaje.method === 'tools/call') {
    const { name, arguments: args } = mensaje.params ?? {};
    let result;
    if (name === 'saludar') result = { content: [{ type: 'text', text: `Hola, ${args?.nombre ?? 'mundo'} desde MCP` }] };
    else if (name === 'sumar') result = { content: [{ type: 'text', text: String((args?.a ?? 0) + (args?.b ?? 0)) }] };
    else result = { content: [{ type: 'text', text: `Herramienta desconocida: ${name}` }], isError: true };
    send({ jsonrpc: '2.0', id: mensaje.id, result });
  } else if (mensaje.id !== undefined) {
    send({ jsonrpc: '2.0', id: mensaje.id, error: { code: -32601, message: 'Método no encontrado' } });
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (trozo) => {
  buffer += trozo;
  for (;;) {
    const corte = buffer.indexOf('\n');
    if (corte < 0) break;
    const linea = buffer.slice(0, corte).trim();
    buffer = buffer.slice(corte + 1);
    if (linea) {
      try { atender(JSON.parse(linea)); } catch { /* línea inválida */ }
    }
  }
});
process.stdin.on('end', () => process.exit(0));
process.stderr.write('fake-mcp iniciado\n');
