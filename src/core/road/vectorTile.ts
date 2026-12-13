/**
 * A small reader for Mapbox vector tiles, the format free OpenStreetMap tile servers use.
 * It only unpacks the layers you ask for, so a huge city tile costs about as much as a small one.
 */

export type TagValue = string | number | boolean;

export interface Feature {
  /** 1 is points, 2 is lines, 3 is areas. */
  kind: number;
  tags: Record<string, TagValue>;
  /** Each part is a flat list: x0, y0, x1, y1, and so on. Units run from 0 to `extent` across the tile. */
  parts: Int32Array[];
}

export interface Layer {
  extent: number;
  features: Feature[];
}

const utf8 = new TextDecoder();

/** Reads protocol buffer fields one after another. */
class Reader {
  at: number;
  end: number;

  constructor(private readonly bytes: Uint8Array, start = 0, end = bytes.length) {
    this.at = start;
    this.end = end;
  }

  varint(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < 10; i++) {
      if (this.at >= this.end) throw new Error('The map tile is cut short.');
      const byte = this.bytes[this.at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
    throw new Error('The map tile has a broken number.');
  }

  /** Calls `visit` for each field. A field the visitor doesn't read is skipped. */
  fields(visit: (field: number, reader: Reader) => void): void {
    while (this.at < this.end) {
      const key = this.varint();
      const wire = key & 7;
      let next: number;
      if (wire === 0) {
        const start = this.at;
        this.varint();
        next = this.at;
        this.at = start;
      } else if (wire === 1) next = this.at + 8;
      else if (wire === 5) next = this.at + 4;
      else if (wire === 2) {
        const size = this.varint();
        next = this.at + size;
      } else throw new Error('The map tile has an unknown field.');
      if (next > this.end) throw new Error('The map tile is cut short.');
      const end = this.end;
      this.end = next;
      visit(key >>> 3, this);
      this.at = next;
      this.end = end;
    }
  }

  text(): string {
    return utf8.decode(this.bytes.subarray(this.at, this.end));
  }

  /** The bytes of the current field, as a reader to come back to later. */
  later(): Reader {
    return new Reader(this.bytes, this.at, this.end);
  }

  numbers(): number[] {
    const out: number[] = [];
    while (this.at < this.end) out.push(this.varint());
    return out;
  }

  real(bytes: 4 | 8): number {
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.at, bytes);
    return bytes === 4 ? view.getFloat32(0, true) : view.getFloat64(0, true);
  }
}

const unzigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);

function readValue(reader: Reader): TagValue {
  let value: TagValue = '';
  reader.fields((field, r) => {
    if (field === 1) value = r.text();
    else if (field === 2) value = r.real(4);
    else if (field === 3) value = r.real(8);
    else if (field === 4 || field === 5) value = r.varint();
    else if (field === 6) value = unzigzag(r.varint());
    else if (field === 7) value = r.varint() !== 0;
  });
  return value;
}

/** Turns drawing commands (move, line, close) into lists of points. */
function readParts(reader: Reader, kind: number): Int32Array[] {
  const parts: Int32Array[] = [];
  let part: number[] = [];
  let x = 0;
  let y = 0;
  const finish = () => {
    if (part.length) parts.push(Int32Array.from(part));
    part = [];
  };
  while (reader.at < reader.end) {
    const command = reader.varint();
    const count = command >>> 3;
    const action = command & 7;
    if (action === 7) {
      if (part.length) part.push(part[0], part[1]);
      continue;
    }
    if (action !== 1 && action !== 2) throw new Error('The map tile has an unknown drawing step.');
    for (let i = 0; i < count; i++) {
      if (action === 1 && kind !== 1) finish();
      x += unzigzag(reader.varint());
      y += unzigzag(reader.varint());
      part.push(x, y);
    }
  }
  finish();
  return parts;
}

function readLayer(reader: Reader): Layer {
  const keys: string[] = [];
  const values: TagValue[] = [];
  const raw: Reader[] = [];
  const layer: Layer = { extent: 4096, features: [] };
  reader.fields((field, r) => {
    if (field === 2) raw.push(r.later());
    else if (field === 3) keys.push(r.text());
    else if (field === 4) values.push(readValue(r));
    else if (field === 5) layer.extent = r.varint();
  });
  for (const item of raw) {
    let tagList: number[] = [];
    let geometry: Reader | null = null;
    let kind = 0;
    item.fields((field, r) => {
      if (field === 2) tagList = r.numbers();
      else if (field === 3) kind = r.varint();
      else if (field === 4) geometry = r.later();
    });
    if (!geometry) continue;
    const tags: Record<string, TagValue> = {};
    for (let i = 0; i + 1 < tagList.length; i += 2) tags[keys[tagList[i]]] = values[tagList[i + 1]];
    layer.features.push({ kind, tags, parts: readParts(geometry, kind) });
  }
  return layer;
}

/** Unpacks the named layers. Layers the tile doesn't have are simply missing from the result. */
export function readTile(bytes: Uint8Array, wanted: readonly string[]): Record<string, Layer> {
  const layers: Record<string, Layer> = {};
  new Reader(bytes).fields((field, r) => {
    if (field !== 3) return;
    const body = r.later();
    let name = '';
    r.later().fields((inner, q) => {
      if (inner === 1) name = q.text();
    });
    if (wanted.includes(name)) layers[name] = readLayer(body);
  });
  return layers;
}
