/** The bar shows Conectar herramientas on its own only at wide widths; narrower, the same help sits in Mi cuenta. This returns whichever disclosure holds it now. */
export function toolsDisclosure(): HTMLDetailsElement | null {
  const tools = document.querySelector<HTMLDetailsElement>('#connect-tools');
  if (tools?.querySelector('summary')?.checkVisibility()) return tools;
  return document.querySelector<HTMLDetailsElement>('#account');
}
