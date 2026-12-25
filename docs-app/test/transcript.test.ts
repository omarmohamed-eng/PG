import test from 'node:test'
import assert from 'node:assert/strict'
import { addSaid, clockOf, readTranscript, saidText, type Said } from '../shared/transcript.ts'

test('WebVTT from Teams and Zoom keeps who spoke and when', () => {
  const teams = 'WEBVTT\r\n\r\nid-1\r\n00:00:03.120 --> 00:00:05.000\r\n<v Omar Salem>Good morning &amp; welcome.</v>\r\n\r\nid-2\r\n00:00:05.500 --> 00:00:08.000\r\n<v Omar Salem>Let us start.</v>\r\n\r\nNOTE nothing here\r\n\r\nid-3\r\n01:02:03.000 --> 01:02:05.000\r\n<v.loud سارة أحمد>الرسايل <b>خلصت</b></v>\r\n'
  assert.deepEqual(readTranscript('\uFEFF' + teams), [{ at: 3, s: 'Good morning & welcome. Let us start.', who: 'Omar Salem' }, { at: 3723, s: 'الرسايل خلصت', who: 'سارة أحمد' }])
  const zoom = 'WEBVTT\n\n1\n00:12.000 --> 00:15.000\nSara Ahmed: The time is 10:30, right?\n\n2\n00:16.000 --> 00:18.000\nYes it is: exactly.\n'
  assert.deepEqual(readTranscript(zoom), [{ at: 12, s: 'The time is 10:30, right?', who: 'Sara Ahmed' }, { at: 16, s: 'exactly.', who: 'Yes it is' }])
})
test('SRT, saved captions and plain text', () => {
  assert.deepEqual(readTranscript('1\n00:00:01,000 --> 00:00:02,500\nأهلا\n\n2\n00:00:03,000 --> 00:00:04,000\nوسهلا'), [{ at: 1, s: 'أهلا وسهلا' }])
  assert.deepEqual(readTranscript('[Omar] 10:02:11\nWe start\n[Sara] 10:03:11\nAll done\n'), [{ at: 0, s: 'We start', who: 'Omar' }, { at: 60, s: 'All done', who: 'Sara' }])
  assert.deepEqual(readTranscript('سطر أول\n\nسطر تاني'), [{ at: -1, s: 'سطر أول' }, { at: -1, s: 'سطر تاني' }])
  assert.deepEqual(readTranscript('  \n '), [])
})
test('pieces of one speech join, and a long pause starts a new line', () => {
  const l: Said[] = []
  addSaid(l, { at: 1, s: 'one' }); addSaid(l, { at: 9, s: 'two' }); addSaid(l, { at: 200, s: 'three' })
  assert.deepEqual(l, [{ at: 1, s: 'one two' }, { at: 200, s: 'three' }])
  assert.equal(saidText([{ at: 65, s: 'hi', who: 'Omar' }, { at: -1, s: 'and more' }]), '[01:05] Omar: hi\nand more')
  assert.equal(clockOf(3661), '1:01:01')
})
