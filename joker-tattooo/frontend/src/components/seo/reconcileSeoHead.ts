export type SeoHeadElement = {
  key: string;
  tag: 'title' | 'meta' | 'link' | 'script';
  attributes?: Record<string, string>;
  text?: string;
};

const ownershipAttribute = 'data-joker-seo';
let activeOwner: string | undefined;

/** Anonymous blocks use type + occurrence, never type alone: distinct entities survive. */
export function schemaHeadElements(schemas: Record<string, unknown>[]): SeoHeadElement[] {
  const occurrences = new Map<string, number>();
  return schemas.map(schema => {
    const identity = typeof schema['@id'] === 'string' ? schema['@id'] : JSON.stringify(schema['@type'] ?? 'anonymous');
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return {
      key: `schema:${identity}:${occurrence}`,
      tag: 'script',
      attributes: { type: 'application/ld+json' },
      text: JSON.stringify(schema),
    };
  });
}

/** Adopt only explicitly owned static nodes; React never renders a competing copy. */
export function reconcileSeoHead(owner: string, desired: SeoHeadElement[]): number {
  activeOwner = owner;
  let writes = 0;
  const existing = new Map<string, Element>();
  for (const node of document.head.querySelectorAll(`[${ownershipAttribute}]`)) {
    const key = node.getAttribute(ownershipAttribute)!;
    if (existing.has(key)) {
      node.remove();
      writes++;
    } else existing.set(key, node);
  }

  for (const descriptor of desired) {
    let node = existing.get(descriptor.key);
    existing.delete(descriptor.key);
    if (node && node.localName !== descriptor.tag) {
      node.remove();
      writes++;
      node = undefined;
    }
    const fresh = !node;
    node ??= document.createElement(descriptor.tag);
    const attributes = { ...descriptor.attributes, [ownershipAttribute]: descriptor.key };
    for (const attribute of [...node.attributes]) {
      if (!(attribute.name in attributes)) {
        node.removeAttribute(attribute.name);
        writes++;
      }
    }
    for (const [name, value] of Object.entries(attributes)) {
      if (node.getAttribute(name) !== value) {
        node.setAttribute(name, value);
        writes++;
      }
    }
    if (descriptor.text !== undefined && node.textContent !== descriptor.text) {
      node.textContent = descriptor.text;
      writes++;
    }
    if (fresh) {
      document.head.appendChild(node);
      writes++;
    }
  }
  for (const node of existing.values()) {
    node.remove();
    writes++;
  }
  return writes;
}

export function releaseSeoHead(owner: string): void {
  // Keep the snapshot until the next owner commits; late outgoing cleanup cannot erase it.
  if (activeOwner === owner) activeOwner = undefined;
}
