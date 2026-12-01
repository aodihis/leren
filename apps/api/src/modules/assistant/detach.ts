/**
 * Consumes `source` to its end whether or not the returned stream is read. The returned stream
 * yields the items in order. Once its reader returns, even before the first read, `source` keeps
 * running and its remaining items are dropped. A failure reaches the reader only while it reads.
 */
export function detach<T>(source: AsyncIterable<T>): AsyncIterable<T> {
  const buffer: { item: T }[] = [];
  let reading = true;
  let finished = false;
  let failure: { error: unknown } | undefined;
  let wake: (() => void) | undefined;

  const notify = () => {
    wake?.();
    wake = undefined;
  };

  const stopReading = () => {
    reading = false;
    buffer.length = 0;
    notify();
  };

  void (async () => {
    try {
      for await (const item of source) {
        if (reading) {
          buffer.push({ item });
          notify();
        }
      }
    } catch (error) {
      failure = { error };
    } finally {
      finished = true;
      notify();
    }
  })();

  const iterator: AsyncIterator<T> = {
    async next() {
      for (;;) {
        if (!reading) {
          break;
        }

        const next = buffer.shift();

        if (next) {
          return { value: next.item, done: false };
        }

        if (failure) {
          stopReading();

          throw failure.error;
        }

        if (finished) {
          break;
        }

        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }

      stopReading();

      return { value: undefined, done: true };
    },
    async return() {
      stopReading();

      return { value: undefined, done: true };
    },
  };

  return { [Symbol.asyncIterator]: () => iterator };
}
