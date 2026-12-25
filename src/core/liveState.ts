/** A value React can subscribe to with useSyncExternalStore. */
export class LiveState<T extends object> {
  private listeners = new Set<() => void>();

  constructor(private value: T) {}

  get = () => this.value;

  set = (change: Partial<T>) => {
    this.value = { ...this.value, ...change };
    this.listeners.forEach((listener) => listener());
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
}
