import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { createMailer } from '../src/mailer';

/** The smallest mail server that accepts one message and records the conversation. */
async function mailServer() {
  const received: string[] = [];
  const server = createServer((socket) => {
    let body = false;
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      const text = chunk.toString();
      received.push(text);
      if (body) {
        if (!text.endsWith('\r\n.\r\n')) return;
        body = false;
        socket.write('250 stored\r\n');
      } else if (text.startsWith('DATA')) {
        body = true;
        socket.write('354 go on\r\n');
      } else socket.write(text.startsWith('QUIT') ? '221 bye\r\n' : '250 ok\r\n');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { received, port: (server.address() as AddressInfo).port, close: () => server.close() };
}

it('delivers to exactly one recipient over SMTP', async () => {
  const server = await mailServer();
  const send = createMailer(`smtp://127.0.0.1:${server.port}?ignoreTLS=true`, 'HosPOS <no-reply@example.test>');
  await send({ to: 'a,owner@example.test', subject: 'Hello', text: 'A link' });
  server.close();
  const talk = server.received.join('');
  expect(talk.match(/RCPT TO:/g)).toHaveLength(1);
  expect(talk).toContain('Subject: Hello');
  expect(talk).toContain('A link');
});

it('reports a mail server that cannot be reached', async () => {
  const server = await mailServer();
  server.close();
  await expect(createMailer(`smtp://127.0.0.1:${server.port}`, 'a@example.test')({ to: 'b@example.test', subject: 's', text: 't' }))
    .rejects.toThrow();
});
