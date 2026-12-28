import vm from 'node:vm';

/** Jest cannot stop synchronous code, so an endless loop would hang the run instead of failing a test. */
export function runWithTimeout<T>(fn: () => T, ms = 5000): T {
  return vm.runInNewContext('fn()', { fn }, { timeout: ms }) as T;
}
