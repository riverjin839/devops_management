import type { ImageFileEntry } from '@/types';

export interface FileNode {
  path: string;
  name: string;
  kind: 'd' | 'f' | 'l' | 'h' | 'o';
  size: number;
  link: string;
  /** 레이어 번호(0부터). 목록에 없는 상위 폴더는 null. */
  layer: number | null;
}

export interface FileTree {
  nodes: Map<string, FileNode>;
  children: Map<string, FileNode[]>;
}

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

export function buildTree(files: ImageFileEntry[]): FileTree {
  const nodes = new Map<string, FileNode>();
  const children = new Map<string, FileNode[]>([['', []]]);
  const add = (n: FileNode) => {
    nodes.set(n.path, n);
    const parent = parentOf(n.path);
    // tar 가 상위 폴더 항목을 빼먹는 일이 있다
    if (parent && !nodes.has(parent)) add({ path: parent, name: parent.split('/').pop()!, kind: 'd', size: 0, link: '', layer: null });
    const list = children.get(parent);
    if (list) list.push(n);
    else children.set(parent, [n]);
  };
  for (const [path, kind, size, link, layer] of files) {
    add({ path, name: path.slice(path.lastIndexOf('/') + 1), kind, size, link, layer });
  }
  for (const list of children.values()) {
    list.sort((a, b) => Number(b.kind === 'd') - Number(a.kind === 'd') || a.name.localeCompare(b.name));
  }
  return { nodes, children };
}

/** 심볼릭 링크를 따라가 실제 항목을 찾는다. 이미지에 없는 곳을 가리키면 null. */
export function resolveLink(tree: FileTree, path: string): FileNode | null {
  let rest = path.split('/');
  let at: string[] = [];
  for (let hops = 0; rest.length;) {
    const part = rest.shift()!;
    if (!part || part === '.') continue;
    if (part === '..') { at.pop(); continue; }
    at.push(part);
    const node = tree.nodes.get(at.join('/'));
    if (!node) return null;
    if (node.kind !== 'l') continue;
    if (++hops > 40) return null;
    at = node.link.startsWith('/') ? [] : at.slice(0, -1);
    rest = [...node.link.split('/'), ...rest];
  }
  return tree.nodes.get(at.join('/')) ?? null;
}
