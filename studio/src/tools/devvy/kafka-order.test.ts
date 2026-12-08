import { describe, expect, it } from 'vitest';
import { newestFirst, type KafkaMessage } from '@/observe/kafka';

const msg = (partition: number, offset: number, timestamp?: number): KafkaMessage => ({
  topic: 't', partition, offset, timestamp, key: { format: 'null', text: '', bytes: 0 }, value: { format: 'text', text: 'v', bytes: 1 },
} as KafkaMessage);

describe('Kafka Topic Viewer list order', () => {
  it('lists the newest message first across partitions and batches', () => {
    // Partition 0 arrives first with newer messages than partition 1's batch that follows it.
    const arrived = [msg(0, 10, 3000), msg(0, 11, 5000), msg(1, 7, 1000), msg(1, 8, 4000), msg(2, 1, 2000)];
    expect(newestFirst(arrived).map((m) => `${m.partition}:${m.offset}`)).toEqual(['0:11', '1:8', '0:10', '2:1', '1:7']);
  });
  it('keeps arrival order, latest first, when the proxy sends no timestamps', () => {
    expect(newestFirst([msg(0, 1), msg(1, 1), msg(0, 2)]).map((m) => `${m.partition}:${m.offset}`)).toEqual(['0:2', '1:1', '0:1']);
  });
});
