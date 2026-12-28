// Bluetooth SIG Heart Rate Service, Heart Rate Measurement (0x2A37).
export function readPulse(view) {
  if (!view || view.byteLength < 2) return null;
  const flags = view.getUint8(0);
  if ((flags & 4) && !(flags & 2)) return null;
  if ((flags & 1) && view.byteLength < 3) return null;
  const bpm = flags & 1 ? view.getUint16(1, true) : view.getUint8(1);
  return bpm > 0 && bpm <= 300 ? bpm : null;
}

export async function connectPulse(bluetooth, signal, onValue, onDisconnect) {
  const device = await bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }] });
  signal.throwIfAborted();
  let channel;
  const changed = (event) => {
    const bpm = readPulse(event.target.value);
    if (bpm !== null && !signal.aborted) onValue(bpm);
  };
  function release() {
    signal.removeEventListener("abort", release);
    device.removeEventListener("gattserverdisconnected", disconnected);
    channel?.removeEventListener("characteristicvaluechanged", changed);
    if (device.gatt?.connected) device.gatt.disconnect();
  }
  function disconnected() {
    release();
    if (!signal.aborted) onDisconnect();
  }
  signal.addEventListener("abort", release, { once: true });
  device.addEventListener("gattserverdisconnected", disconnected);
  try {
    const server = await device.gatt.connect();
    signal.throwIfAborted();
    const service = await server.getPrimaryService("heart_rate");
    channel = await service.getCharacteristic("heart_rate_measurement");
    signal.throwIfAborted();
    channel.addEventListener("characteristicvaluechanged", changed);
    await channel.startNotifications();
    signal.throwIfAborted();
  } catch (error) {
    release();
    throw error;
  }
}
