import type { Project, Source } from "./types";

const NAME = "voicemaster_studio";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("projects", { keyPath: "id" });
      request.result.createObjectStore("sources", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode), request = run(tx);
      tx.oncomplete = () => resolve((request ? request.result : undefined) as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Studio transaction aborted"));
    });
  } finally { db.close(); }
}

export const allProjects = () => transact<Project[]>(["projects"], "readonly", (tx) => tx.objectStore("projects").getAll());
export const loadSource = (id: string) => transact<Source | undefined>(["sources"], "readonly", (tx) => tx.objectStore("sources").get(id));
export const saveSource = (source: Source) => transact<void>(["sources"], "readwrite", (tx) => { tx.objectStore("sources").put(source); });
export const saveProject = (project: Project) => transact<void>(["projects"], "readwrite", (tx) => { tx.objectStore("projects").put(project); });
export const deleteProject = (id: string) => transact<void>(["projects"], "readwrite", (tx) => { tx.objectStore("projects").delete(id); });

export async function adoptProjects(from: string, to: string) {
  for (const project of await allProjects()) if (project.ownerId === from) await saveProject({ ...project, ownerId: to });
}

/** מוחק אודיו שאף פרויקט אינו משתמש בו. אודיו מהיממה האחרונה נשמר, למקרה של ביטול פעולה בכרטיסייה אחרת. */
export async function collectGarbage() {
  const used = new Set((await allProjects()).flatMap((p) => [...p.clips.map((c) => c.sourceId), ...(p.patterns ?? []).flatMap((x) => x.channels.flatMap((c) => c.sampleId ?? []))]));
  const cutoff = Date.now() - 86_400_000;
  await transact<void>(["sources"], "readwrite", (tx) => {
    const request = tx.objectStore("sources").openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const source = cursor.value as Source;
      if (!used.has(source.id) && source.createdAt < cutoff) cursor.delete();
      cursor.continue();
    };
  });
}
