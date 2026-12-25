/**
 * Local addition: lets the app show what a cube sent and was sent, so a fault with a cube nobody here
 * owns can still be understood. Motion data is left out, since it arrives many times a second.
 */
let listener: ((line: string) => void) | null = null;

export function listenToWire(listen: ((line: string) => void) | null): void {
    listener = listen;
}

export function trace(label: string, bytes?: ArrayLike<number>): void {
    if (!listener) return;
    const hex = bytes ? ' ' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('') : '';
    listener(label + hex);
}
