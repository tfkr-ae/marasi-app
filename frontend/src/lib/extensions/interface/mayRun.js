/**
 * Whether interfaces may run in this app, by its config (GetMarasiConfig):
 * everywhere but on iOS, where Settings → Extensions turns them on. Not
 * before the config is read.
 */
export function interfacesMayRun({ DesktopOS, IOSExtensionInterfaces }) {
  if (!DesktopOS) return false;
  return DesktopOS !== "ios" || Boolean(IOSExtensionInterfaces);
}
