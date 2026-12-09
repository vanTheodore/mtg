import { afterEach, describe, expect, test } from 'bun:test';
import { EngineClient } from '../client';

// Exercise the actual client lifecycle without a second engine. A browser
// Worker error is asynchronous, so both in-flight requests must settle and a
// future explicit start must create a fresh worker.
const originalWorker = globalThis.Worker;
const originalSetTimeout = globalThis.setTimeout;
const originalClearTimeout = globalThis.clearTimeout;
const timers = new Set<ReturnType<typeof setTimeout>>();

class FakeWorker {
  static instances: FakeWorker[] = [];
  listeners: Record<string, Array<(event: any) => void>> = {};
  terminated = false;
  throwOnPost = false;
  constructor() { FakeWorker.instances.push(this); }
  addEventListener(type: string, callback: (event: any) => void) { (this.listeners[type] ??= []).push(callback); }
  postMessage(_message: unknown) { if (this.throwOnPost) throw new Error('clone failed'); }
  terminate() { this.terminated = true; }
  emit(type: string, event: unknown) { for (const fn of this.listeners[type] ?? []) fn(event); }
}

function install() {
  FakeWorker.instances = [];
  globalThis.Worker = FakeWorker as unknown as typeof Worker;
  globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const timer = originalSetTimeout(fn, ms, ...args); timers.add(timer); return timer;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((timer: ReturnType<typeof setTimeout>) => {
    timers.delete(timer); originalClearTimeout(timer);
  }) as typeof clearTimeout;
}

afterEach(() => {
  for (const timer of timers) originalClearTimeout(timer);
  timers.clear();
  globalThis.Worker = originalWorker;
  globalThis.setTimeout = originalSetTimeout;
  globalThis.clearTimeout = originalClearTimeout;
});

describe('EngineClient failure and recovery', () => {
  test('a worker crash rejects all pending requests, clears timers, and cannot poison a new worker', async () => {
    install();
    const client = new EngineClient();
    const first = client.view(0), second = client.view(1);
    const worker = FakeWorker.instances[0]!;
    expect(timers.size).toBe(2);
    worker.emit('error', {message:'worker crashed'});
    expect((await Promise.allSettled([first, second])).map(result => result.status)).toEqual(['rejected', 'rejected']);
    expect(timers.size).toBe(0);
    expect(worker.terminated).toBe(true);
    const third = client.view(0);
    expect(FakeWorker.instances).toHaveLength(2);
    // Delayed errors from the replaced worker must not reject the new request.
    worker.emit('error', {message:'late old error'});
    worker.emit('message', {data:{id:3,reply:{ok:false,error:'late old response'}}});
    FakeWorker.instances[1]!.emit('message', {data:{id:3,reply:{ok:true}}});
    expect((await third).ok).toBe(true);
    client.terminate();
    expect(timers.size).toBe(0);
  });

  test('repeated termination rejects pending work and old workers cannot affect reopened sessions', async () => {
    install();
    const client = new EngineClient();
    for (let i = 0; i < 12; i++) {
      const pending = client.view(0);
      const worker = FakeWorker.instances[i]!;
      expect(timers.size).toBe(1);
      client.terminate();
      expect((await Promise.allSettled([pending]))[0].status).toBe('rejected');
      expect(worker.terminated).toBe(true);
      expect(timers.size).toBe(0);
      worker.emit('error', {message:'after close'});
    }
    const reopened = client.view(0);
    FakeWorker.instances[0]!.emit('message', {data:{id:13, reply:{ok:false}}});
    FakeWorker.instances[12]!.emit('message', {data:{id:13, reply:{ok:true}}});
    expect((await reopened).ok).toBe(true);
    client.terminate();
    expect(timers.size).toBe(0);
  });

  test('an unserializable payload does not start a worker or retain a timer', async () => {
    install();
    const client = new EngineClient();
    const circular: { self?: unknown } = {};
    circular.self = circular;
    await expect(client.init(circular)).rejects.toThrow();
    expect(FakeWorker.instances).toHaveLength(0);
    expect(timers.size).toBe(0);
    client.terminate();
  });

  test('a synchronous postMessage failure leaves no pending request or timeout', async () => {
    install();
    const client = new EngineClient();
    const first = client.view(0);
    const worker = FakeWorker.instances[0]!;
    worker.emit('message', {data:{id:1,reply:{ok:true}}});
    await first;
    worker.throwOnPost = true;
    await expect(client.view(1)).rejects.toThrow('clone failed');
    expect(timers.size).toBe(0);
    client.terminate();
  });
});
