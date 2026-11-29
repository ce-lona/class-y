// English texts for the grouped team list and the overview contract items. Counterpart of de-team-groups.ts.
import type { Messages } from "./types";

export const teamGroupsEn: Messages["teamGroups"] = {
  subtitle: "Everyone in your company, with their contracts.",
  roleAll: "All",
  roleFilterLabel: "Filter by role",
  rolePills: {
    company_admin: "Admins",
    coordinator: "Course coordination",
    bookkeeper: "Bookkeeping",
    trainer: "Trainers",
  },
  export: "Export",
  groups: {
    todo: { title: "To review", hint: "approve, clarify, confirm" },
    wait: { title: "Waiting on others", hint: "acceptance or master data" },
    team: { title: "Everyone else", hint: "" },
  },
  archive: "{count} ended contracts",
  archiveOne: "1 ended contract",
  adminLine: "Manages the whole company",
  bookkeeperLine: "Reads credit notes and statements",
  coordinatorLine: "Coordinates {studios}",
  empty: "Nobody matches these filters.",
  bookkeepersTitle: "Manage bookkeeping",
  reasons: {
    approval: "Approval requested",
    approvalWaiting: "Waiting for company admin",
    request: "Employment type change requested",
    unresolved: "Employment type open",
    unresolvedWaiting: "Employment type open",
    offerOpen: "Offer not accepted",
    gaps: "Master data missing",
    confirm: "Not confirmed yet",
    reconfirm: "Master data changed",
    supplier: "Supplier no. missing",
    ended: "Ended",
    declined: "Declined",
    ready: "Ready for billing",
  },
  overview: {
    todo: "{count} contracts still to review",
    todoOne: "1 contract still to review",
    wait: "{count} contracts waiting on trainers",
    waitOne: "1 contract waiting on the trainer",
    waitHint: "No credit note without acceptance and complete master data.",
  },
};
