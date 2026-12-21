export const kinds = ["Idea", "Task", "Note"];
export const priorities = ["Normal", "High", "Urgent", "Critical"];
export const destinations = ["Main Portal", "Film Studio", "Music Studio"];
export const initial = () => ({
  operationId: crypto.randomUUID(),
  kind: kinds[0],
  priority: priorities[0],
  title: "",
  body: "",
  destination: destinations[0],
  agentId: "",
  projectId: "",
  dueAt: "",
  attachments: [] as {name:string,size:number,sha256:string,content:string}[],
});
export type Draft = ReturnType<typeof initial>;
export function valid(x: Draft) {
  return (
    !!x &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x.operationId) &&
    kinds.includes(x.kind) &&
    priorities.includes(x.priority) &&
    destinations.includes(x.destination) &&
    [x.title, x.body, x.projectId, x.agentId, x.dueAt].every(
      (s) => typeof s === "string",
    ) &&
    !!x.title.trim() &&
    Array.isArray(x.attachments) && x.attachments.length<=1 &&
    x.attachments.every(a=>a&&typeof a.name==="string"&&typeof a.content==="string"&&a.content.length<1400000&&
      Number.isSafeInteger(a.size)&&a.size>0&&a.size<=1048576&&/^[a-f0-9]{64}$/.test(a.sha256))
  );
}
export function allowed(url: string, links: string[]) {
  return links.includes(url);
}
export type Receipt = {
  operationId: string;
  serverId: string;
  revision: string;
};
export function reconcile(draft: Draft, receipt: Receipt | null) {
  if (!receipt) return "pending";
  return receipt.operationId === draft.operationId &&
    receipt.serverId &&
    receipt.revision
    ? "acknowledged"
    : "conflict";
}
export function reorder(items: string[], from: string, to: string) {
  const copy = items.slice();
  if (copy.includes(from) && copy.includes(to)) {
    const index = copy.indexOf(to);
    copy.splice(copy.indexOf(from), 1);
    copy.splice(index, 0, from);
  }
  return copy;
}
