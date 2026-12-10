// gRPC examples: every rpc's request and response gets an example made from its message in the Protobuf JSON mapping
// (one message of a stream, its place says so); a message with a oneof has one example per member of its first oneof,
// each under that member's option of the lines' switch (the examples follow the member chosen there).
import { describe, expect, it } from 'vite-plus/test'
import { generateProtoExample } from '../../../src/core/generate'
import { protoOneofs, protoSampleOf } from '../../../src/core/sample'
import type { ApiInput } from '../../../src/core/types'
import { examplesOf, exampleSides, pairExamples, placeOf } from '../../../src/lines/examples'
import { toDocument } from '../../../src/worker/convert'
import { protoLines } from '../../helpers/proto-rpc'

const PROTO = `syntax = "proto3";
package t.v1;
import "google/protobuf/timestamp.proto";
import "google/protobuf/duration.proto";
import "google/protobuf/wrappers.proto";
import "google/protobuf/struct.proto";
import "google/protobuf/any.proto";
import "google/protobuf/empty.proto";
import "google/protobuf/field_mask.proto";

service Transport {
  rpc Deliver(stream ClientMessage) returns (stream ServerMessage);
  rpc Get(GetRequest) returns (Node);
  rpc Ping(google.protobuf.Empty) returns (google.protobuf.Empty);
}

message ClientMessage {
  string request_id = 1;
  oneof payload {
    Auth auth = 2;
    int64 seq = 3;
    Kinds kinds = 4;
  }
  oneof extra {
    string note = 5;
    int32 code = 6;
  }
}
message Auth { string client_id = 1; Inner inner = 2; }
message Inner { oneof pick { string a = 1; string b = 2; } }
message Kinds {
  int64 i64 = 1;
  uint64 u64 = 2;
  sint64 s64 = 3;
  fixed64 f64 = 4;
  int32 i32 = 5;
  double d = 6;
  bool flag = 7;
  bytes raw = 8;
  Color color = 9;
  string with_name = 10 [json_name = "customName"];
  repeated string tags = 11;
  map<string, int64> counts = 12;
  google.protobuf.Timestamp at = 13;
  google.protobuf.Duration took = 14;
  google.protobuf.Int64Value big = 15;
  google.protobuf.StringValue label = 16;
  google.protobuf.Struct meta = 17;
  google.protobuf.Any any = 18;
  google.protobuf.Empty nothing = 19;
  google.protobuf.FieldMask mask = 20;
}
enum Color { COLOR_UNSPECIFIED = 0; COLOR_RED = 1; }
message ServerMessage { string request_id = 1; oneof payload { Auth auth = 2; string error = 3; } }
message GetRequest { string id = 1; }
message Node { string id = 1; repeated Node children = 2; Node parent = 3; }
`

const doc = async () => toDocument({ proto: { 'x.proto': PROTO } } as ApiInput)

describe('the Protobuf JSON mapping of a message', () => {
  it('each type as its JSON form: 64-bit integers as strings, bytes base64, enums by name, well-known types', async () => {
    const v = protoSampleOf(await doc(), '/components/messages/t.v1.Kinds')
    expect(v).toEqual({
      i64: '0',
      u64: '0',
      s64: '0',
      f64: '0',
      i32: 0,
      d: 0,
      flag: true,
      raw: 'U3dhZ2dlciByb2Nrcw==',
      color: 'COLOR_UNSPECIFIED',
      customName: 'string',
      tags: ['string'],
      counts: { key: '0' },
      at: '2024-01-15T09:30:00Z',
      took: '3.5s',
      big: '0',
      label: 'string',
      meta: {},
      any: { '@type': 'type.googleapis.com/google.protobuf.Empty' },
      nothing: {},
      mask: 'name,displayName',
    })
  })

  it('a recursive message stops where it repeats', async () => {
    expect(protoSampleOf(await doc(), '/components/messages/t.v1.Node')).toEqual({ id: 'string', children: [] })
  })

  it('a oneof: its first member, or the one picked in the message itself; a nested oneof keeps its first', async () => {
    const d = await doc()
    const m = '/components/messages/t.v1.ClientMessage'
    expect(protoOneofs(d, m)).toEqual([
      { name: 'payload', members: ['auth', 'seq', 'kinds'] },
      { name: 'extra', members: ['note', 'code'] },
    ])
    expect(protoSampleOf(d, m)).toEqual({ requestId: 'string', auth: { clientId: 'string', inner: { a: 'string' } }, note: 'string' })
    expect(protoSampleOf(d, m, undefined, undefined, { payload: 'seq' })).toEqual({ requestId: 'string', seq: '0', note: 'string' })
    expect(generateProtoExample(d, '#' + m, { oneofs: { payload: 'seq', extra: 'code' } })).toEqual({
      requestId: 'string',
      seq: '0',
      code: 0,
    })
  })
})

describe('the examples of an rpc', () => {
  it('a message without a oneof: one example each way', async () => {
    const items = examplesOf(await protoLines(PROTO, 'Transport/Get'))
    expect(items.map((x) => [placeOf(x).label, x.generated, x.title, x.parts[0]!.value])).toEqual([
      ['Request', true, undefined, '{"id":"string"}'],
      ['Returns', true, undefined, '{"id":"string","children":[]}'],
    ])
    // well-known types as the message: their JSON form
    const empty = examplesOf(await protoLines(PROTO, 'Transport/Ping'))
    expect(empty.map((x) => x.parts[0]!.value)).toEqual(['{}', '{}'])
  })

  it('a stream: its example is one message of the stream', async () => {
    const items = examplesOf(await protoLines(PROTO, 'Transport/Deliver'))
    expect([...new Set(items.map((x) => placeOf(x).label))]).toEqual(['Request · one stream message', 'Returns · one stream message'])
  })

  it('a top-level oneof: one example per member, titled by it, under its option of the lines’ switch', async () => {
    const lines = await protoLines(PROTO, 'Transport/Deliver')
    const items = examplesOf(lines)
    expect(items.map((x) => [placeOf(x).kind, x.title, JSON.parse(x.parts[0]!.value)])).toEqual([
      ['request', 'auth', { requestId: 'string', auth: { clientId: 'string', inner: { a: 'string' } }, note: 'string' }],
      ['request', 'seq', { requestId: 'string', seq: '0', note: 'string' }],
      ['request', 'kinds', expect.objectContaining({ requestId: 'string', kinds: expect.objectContaining({ i64: '0' }), note: 'string' })],
      ['other', 'auth', { requestId: 'string', auth: { clientId: 'string', inner: { a: 'string' } } }],
      ['other', 'error', { requestId: 'string', error: 'string' }],
    ])
    // each under its member's option of the payload switch (the extra oneof: no examples of its own)
    const strips = lines.filter((l) => l.kind === 'choices' && !l.example)
    const payload = strips[0]!
    expect(payload.choices!.map((o) => o.label)).toEqual(['auth · #2', 'seq · #3', 'kinds · #4'])
    expect(items.slice(0, 3).map((x) => x.choice)).toEqual([0, 1, 2].map((i) => [payload.group, i]))
    // never drawn in the lines
    expect(lines.filter((l) => l.example).every((l) => l.opts?.length === 1)).toBe(true)
  })

  it('a comparison: each member example made from its version, paired by member', async () => {
    const after = PROTO.replace('int64 seq = 3;', 'int64 seq = 3;\n    string token = 7;').replace(
      'message Auth { string client_id = 1;',
      'message Auth { string client_id = 1; bool fresh = 3;',
    )
    const { before, after: a } = exampleSides(examplesOf(await protoLines(after, 'Transport/Deliver', PROTO)))
    const pairs = pairExamples(before, a).filter((p) => p.where.startsWith('Request'))
    expect(pairs.map((p) => [p.after?.title ?? p.before?.title, p.status])).toEqual([
      ['auth', 'changed'],
      ['seq', 'unchanged'],
      ['token', 'added'],
      ['kinds', 'unchanged'],
    ])
  })
})
