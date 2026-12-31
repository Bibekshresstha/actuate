import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartQueue } from '../theme/assets/cart-items.js';

/** A cart that applies /cart/change.js by line key, as Shopify does, and keeps a log of requests. */
function fakeServer(titles: string[]) {
  let lines = titles.map((title, index) => ({ key: `${100 + index}:0`, title, quantity: 1 }));
  const requests: Array<[string, number]> = [];
  let inFlight = 0;
  let mostInFlight = 0;
  const send = async (key: string, quantity: number) => {
    requests.push([key, quantity]);
    inFlight += 1;
    mostInFlight = Math.max(mostInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 40));
    inFlight -= 1;
    const line = lines.find((candidate) => candidate.key === key);
    if (!line) throw new Error('That line is not in the cart.');
    if (quantity === 0) lines = lines.filter((candidate) => candidate !== line);
    else line.quantity = quantity;
  };
  return {
    send,
    requests,
    key: (title: string) => lines.find((line) => line.title === title)!.key,
    state: () => lines.map((line) => `${line.title} x${line.quantity}`),
    mostInFlight: () => mostInFlight,
  };
}

describe('cart queue (drawer and cart page)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('names lines by key, so a removal can not shift a waiting change onto another line (QA B1)', async () => {
    const server = fakeServer(['Puller Pair', 'Switch Tester 9', 'Plate Stabilizer Set']);
    const errors: unknown[] = [];
    const queue = new CartQueue(server.send, { onError: (error: unknown) => errors.push(error) });
    const puller = server.key('Puller Pair');
    const tester = server.key('Switch Tester 9');

    queue.set(tester, 2); // + on Switch Tester 9
    await vi.advanceTimersByTimeAsync(200); // within the debounce
    const done = queue.remove(puller); // Remove on Puller Pair
    await vi.advanceTimersByTimeAsync(1000);
    await done;

    expect(server.requests.every(([key]) => typeof key === 'string' && key.includes(':'))).toBe(true);
    expect(server.state()).toEqual(['Switch Tester 9 x2', 'Plate Stabilizer Set x1']);
    expect(errors).toEqual([]);
    expect(queue.busy).toBe(false);
  });

  it('sends one removal for + then Remove on the same line, never a change to a line that is gone', async () => {
    const server = fakeServer(['Puller Pair', 'Switch Tester 9']);
    const errors: unknown[] = [];
    const queue = new CartQueue(server.send, { onError: (error: unknown) => errors.push(error) });
    const puller = server.key('Puller Pair');

    queue.set(puller, 2);
    const done = queue.remove(puller);
    queue.set(puller, 3); // a tap on the dimmed line while the removal is in flight
    await vi.advanceTimersByTimeAsync(1000);
    await done;

    expect(server.requests).toEqual([[puller, 0]]);
    expect(server.state()).toEqual(['Switch Tester 9 x1']);
    expect(errors).toEqual([]);
  });

  it('folds quick taps into one request and reports the wanted quantity until it is confirmed', async () => {
    const server = fakeServer(['Switch Tester 9']);
    const queue = new CartQueue(server.send);
    const tester = server.key('Switch Tester 9');

    queue.set(tester, 2);
    queue.set(tester, 3);
    queue.set(tester, 4);
    expect(queue.busy).toBe(true);
    expect(queue.wanted(tester)).toBe(4);
    expect(server.requests).toEqual([]);

    await vi.advanceTimersByTimeAsync(350); // the debounce fires; the request is in flight
    expect(server.requests).toEqual([[tester, 4]]);
    expect(queue.wanted(tester)).toBe(4);

    await vi.advanceTimersByTimeAsync(100);
    expect(queue.busy).toBe(false);
    expect(queue.wanted(tester)).toBeUndefined();
    expect(server.state()).toEqual(['Switch Tester 9 x4']);
  });

  it('runs requests one at a time and keeps a newer tap that arrives while one is in flight', async () => {
    const server = fakeServer(['Puller Pair', 'Switch Tester 9']);
    const queue = new CartQueue(server.send);
    const puller = server.key('Puller Pair');
    const tester = server.key('Switch Tester 9');

    queue.set(puller, 2);
    queue.flush();
    queue.set(tester, 5);
    queue.flush();
    queue.set(puller, 3); // while the first request is still in flight
    await vi.advanceTimersByTimeAsync(20);
    expect(queue.wanted(puller)).toBe(3);
    const done = queue.flush();
    await vi.advanceTimersByTimeAsync(1000);
    await done;

    expect(server.mostInFlight()).toBe(1);
    expect(server.requests).toEqual([
      [puller, 2],
      [tester, 5],
      [puller, 3],
    ]);
    expect(server.state()).toEqual(['Puller Pair x3', 'Switch Tester 9 x5']);
    expect(queue.busy).toBe(false);
  });

  it('reports a failed request and frees the line, so the cart can be shown as the server has it', async () => {
    const errors: string[] = [];
    const queue = new CartQueue(
      async () => {
        throw new Error('Only 2 left');
      },
      { onError: (error: unknown) => errors.push((error as Error).message) },
    );
    queue.set('100:0', 9);
    await vi.advanceTimersByTimeAsync(400);
    expect(errors).toEqual(['Only 2 left']);
    expect(queue.busy).toBe(false);
    expect(queue.wanted('100:0')).toBeUndefined();
  });

  it('keeps each change for the next page from the tap until the server confirms it', async () => {
    const server = fakeServer(['Puller Pair', 'Switch Tester 9']);
    const kept = new Map<string, number>();
    const memory = {
      keep: (key: string, quantity: number) => void kept.set(key, quantity),
      settle: (key: string, quantity?: number) => {
        if (quantity === undefined || kept.get(key) === quantity) kept.delete(key);
      },
    };
    const queue = new CartQueue(server.send, { memory });
    const puller = server.key('Puller Pair');
    const tester = server.key('Switch Tester 9');

    queue.set(puller, 2);
    expect(Object.fromEntries(kept)).toEqual({ [puller]: 2 }); // kept before any request goes
    queue.flush();
    queue.set(puller, 3); // a newer tap while 2 is in flight
    queue.remove(tester);
    await vi.advanceTimersByTimeAsync(45); // 2 confirmed: 3 is still to come, so it stays kept
    expect(Object.fromEntries(kept)).toEqual({ [puller]: 3, [tester]: 0 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(kept.size).toBe(0);
    expect(server.state()).toEqual(['Puller Pair x3']);
  });

  it('keeps a change that got no answer for the next page, and forgets one the cart refused', async () => {
    const kept = new Map<string, number>();
    const memory = {
      keep: (key: string, quantity: number) => void kept.set(key, quantity),
      settle: (key: string, quantity?: number) => {
        if (quantity === undefined || kept.get(key) === quantity) kept.delete(key);
      },
    };
    let answer: Error = new TypeError('Failed to fetch'); // a reload cancels it, even before pagehide
    const refused = (error: unknown) => Number.isInteger((error as { status?: number }).status);
    const queue = new CartQueue(
      async () => {
        throw answer;
      },
      { memory, refused },
    );
    queue.set('100:0', 2);
    await vi.advanceTimersByTimeAsync(400);
    expect(Object.fromEntries(kept)).toEqual({ '100:0': 2 }); // pagehide and the next page send it

    answer = Object.assign(new Error('Only 1 left'), { status: 422 });
    queue.set('101:0', 4);
    await vi.advanceTimersByTimeAsync(400);
    expect(kept.has('101:0')).toBe(false);
    expect(kept.get('100:0')).toBe(2);

    // A refusal while a newer tap on the same line waits forgets nothing: the newer tap is kept.
    let release: () => void = () => undefined;
    const slow = new CartQueue(
      () =>
        new Promise((_, reject) => {
          release = () => reject(Object.assign(new Error('Only 1 left'), { status: 422 }));
        }),
      { memory, refused },
    );
    slow.set('102:0', 3);
    await vi.advanceTimersByTimeAsync(400); // 3 is in flight
    slow.set('102:0', 5);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(kept.get('102:0')).toBe(5);
  });

  it('tells subscribers about every change and lets them unsubscribe', async () => {
    const queue = new CartQueue(async () => undefined);
    let calls = 0;
    const unsubscribe = queue.subscribe(() => {
      calls += 1;
    });
    queue.set('100:0', 2);
    expect(calls).toBe(1);
    unsubscribe();
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toBe(1);
  });
});
