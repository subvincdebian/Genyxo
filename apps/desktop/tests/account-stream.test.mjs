import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountStreamDecoder, MAX_FRAME_BYTES } from '../src/account-stream/decoder.ts';

const encode = text => new TextEncoder().encode(text);
const frame = object => `data: ${JSON.stringify(object)}\n\n`;
function read(text) {
  const decoder = new AccountStreamDecoder();
  return [...decoder.push(encode(text)), ...decoder.finish()];
}

test('matches account conversation/token/done (not Gateway delta or usage), for every byte split', () => {
  const data = encode('\uFEFF:keepalive\r\n\r\n' +
    'event: message\r\nid: 87\r\nretry: 1000\r\n' +
    'data: {"status":"conversation",\r\ndata: "conversationId":7,"conversationTitle":"Тест"}\r\n\r\n' +
    'data:{"token":"文🍋","conversationId":7}\r\r' +
    frame({status:'done', messageId:19, creditBalance:0.5}));
  const expected = [
    {type:'conversation', conversationId:7, conversationTitle:'Тест'},
    {type:'token', token:'文🍋', conversationId:7},
    {type:'done', messageId:19, creditBalance:0.5}
  ];
  for (let i = 0; i <= data.length; i++) {
    const d = new AccountStreamDecoder();
    assert.deepEqual([...d.push(data.subarray(0, i)), ...d.push(data.subarray(i)), ...d.finish()], expected);
  }
  const d = new AccountStreamDecoder();
  assert.deepEqual([...data].flatMap(byte => d.push(Uint8Array.of(byte))), expected);
  assert.deepEqual(d.finish(), []);
});

test('forwards only allowlisted fields, never mistakes extension events for terminal data', () => {
  const stream = ': comment\n\nretry: 20\n\nevent: diagnostic\ndata: {"error":"other contract"}\n\n' +
    frame({status:'activity', step:'preview'}) +
    frame({delta:'not account token'}) +
    frame({status:'conversation', conversationId:3, private:'drop'}) +
    frame({token:'', conversationId:3}) +
    frame({status:'done', messageId:8, creditBalance:0, usage:500});
  assert.deepEqual(read(stream), [
    {type:'unknown'}, {type:'unknown'}, {type:'unknown'},
    {type:'conversation', conversationId:3}, {type:'token', token:'', conversationId:3},
    {type:'done', messageId:8, creditBalance:0}
  ]);
});

test('rollback data from server error is optional, and null differs from absent', () => {
  for (const detail of [{}, {conversationId:null, rolledBack:true}, {conversationId:13, rolledBack:false}]) {
    const value = {error:'Unavailable', ...detail};
    assert.deepEqual(read(frame(value) + frame({status:'done', messageId:2, creditBalance:20})),
      [{type:'server-error', ...value}]);
  }
});

test('EOF, incomplete frame or partial UTF-8 is not done or billable', () => {
  for (const text of ['', ':end\n', 'data: {"status":"done","messageId":2,"creditBalance":9}\n']) {
    assert.deepEqual(read(text), [{type:'interrupted', reason:'eof'}]);
  }
  const d = new AccountStreamDecoder();
  assert.deepEqual(d.push(encode('data: {"token":"🍋').slice(0, -1)), []);
  assert.deepEqual(d.finish(), [{type:'interrupted', reason:'eof'}]);
  assert.deepEqual(d.finish(), []);
  assert.deepEqual(d.push(encode(frame({status:'done', messageId:2, creditBalance:9}))), []);
});

test('rejects malformed JSON, malformed known fields, and the Gateway [DONE] sentinel', () => {
  for (const text of ['data: {\n\n', 'data: [DONE]\n\n', 'data: []\n\n', 'data: null\n\n',
    frame({token:7, conversationId:1}), frame({token:'yes', conversationId:'1'}),
    frame({status:'conversation', conversationId:0}), frame({status:'conversation', conversationId:1, conversationTitle:3}),
    frame({status:'done', messageId:1, creditBalance:null}), frame({status:'done', messageId:1}),
    frame({status:'done', messageId:2**53, creditBalance:10}), frame({error:'bad', rolledBack:'yes'})]) {
    assert.deepEqual(read(text), [{type:'interrupted', reason:'invalid-frame'}]);
  }
  const d = new AccountStreamDecoder();
  assert.deepEqual(d.push(Uint8Array.of(100,97,116,97,58,0xff,10,10)), [{type:'interrupted', reason:'invalid-frame'}]);
});

test('limits both unterminated lines and frames with many short lines', () => {
  for (const text of ['d'.repeat(MAX_FRAME_BYTES + 1), 'data:\n'.repeat(Math.ceil(MAX_FRAME_BYTES / 6) + 1)]) {
    const d = new AccountStreamDecoder();
    assert.deepEqual(d.push(encode(text)), [{type:'interrupted', reason:'frame-too-large'}]);
    assert.deepEqual(d.finish(), []);
  }
});

test('a completed frame wins once, irrespective of late bytes and repeated finish', () => {
  const d = new AccountStreamDecoder();
  const terminal = {status:'done', messageId:21, creditBalance:6};
  assert.deepEqual(d.push(encode(frame(terminal) + frame(terminal) + 'data: {\n\n')),
    [{type:'done', messageId:21, creditBalance:6}]);
  assert.deepEqual(d.push(encode(frame({error:'late'}))), []);
  assert.deepEqual(d.finish(), []);
});
