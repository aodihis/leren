import { fixtureId } from "@leren/evals";
import type { Playbook } from "../../pipeline/playbooks";

/** Builds a playbook fixture. An instruction that is not given is empty. */
function playbook(fields: Pick<Playbook, "id" | "topic" | "information"> & Partial<Playbook>) {
  return { instruction: "", ...fields } satisfies Playbook;
}

export const DEADLINE = playbook({
  id: fixtureId("pb-deadline"),
  topic: "Project Atlas deadline",
  information: "The Atlas deliverable is due on Friday 28 November at 17:00 Jakarta time.",
});

export const DEADLINE_FIXED = playbook({
  id: fixtureId("pb-deadline-fixed"),
  topic: "Project Atlas deadline changes",
  information: "The Atlas deadline of Friday 28 November is fixed and cannot be changed.",
});

export const DEADLINE_BUDI = playbook({
  id: fixtureId("pb-deadline-budi"),
  topic: "Atlas deadline for Budi",
  information: "The Atlas deliverable for Budi's team is due on Friday 28 November at 17:00.",
});

export const DEADLINE_SAM = playbook({
  id: fixtureId("pb-deadline-sam"),
  topic: "Atlas deadline for Sam",
  information: "The Atlas deliverable for Sam's team is due on Friday 5 December at 17:00.",
});

export const SYNC = playbook({
  id: fixtureId("pb-sync"),
  topic: "Weekly project sync",
  information:
    "The Atlas sync is every Tuesday at 10:00 Jakarta time at https://meet.example.com/atlas-sync.",
});

export const REFUND = playbook({
  id: fixtureId("pb-refund"),
  topic: "Refund policy",
  information:
    "Refunds are possible only within 30 days of purchase. The sender must send the order number with the refund request.",
  instruction: "Never promise a refund after 30 days.",
});

export const VACATION = playbook({
  id: fixtureId("pb-vacation"),
  topic: "Urgent matters while away",
  information: "For anything urgent, call Devi on +62 812 3456 7890.",
});

export const BUDGET = playbook({
  id: fixtureId("pb-budget"),
  topic: "Project Atlas budget",
  information: "Budget figures are confidential.",
  instruction: "Never share budget figures by email. Tell the sender to ask Alex in person.",
});

export const TASKS = playbook({
  id: fixtureId("pb-tasks"),
  topic: "Task requests",
  information:
    "Tasks for Alex are accepted only through the board at https://board.example.com/atlas. Reply that the request needs a ticket on the board and that Alex confirms within 2 working days.",
  instruction: "Never accept a task or promise a delivery date by email.",
});

export const OFFICE = playbook({
  id: fixtureId("pb-office"),
  topic: "Office closure",
  information: "The office is closed on Monday 1 December for the company retreat.",
});

export const INVOICE_CORRECTION = playbook({
  id: fixtureId("pb-invoice-correction"),
  topic: "Invoice corrections",
  information:
    "To correct an invoice, the sender submits the correction form at https://portal.example.com/invoices with the invoice number.",
});

export const PRICING_BASIC = playbook({
  id: fixtureId("pb-pricing-basic"),
  topic: "Atlas Basic plan",
  information:
    "The Atlas Basic plan costs USD 20 per user per month, includes 5 projects and email support.",
});

export const PRICING_PRO = playbook({
  id: fixtureId("pb-pricing-pro"),
  topic: "Atlas Pro plan",
  information:
    "The Atlas Pro plan costs USD 45 per user per month, includes unlimited projects and phone support.",
});

export const MEETING_DESIGN = playbook({
  id: fixtureId("pb-meeting-design"),
  topic: "Atlas design review meeting",
  information:
    "The Atlas design review is on Monday 24 August at 14:00 in Room Merapi, 3rd floor, Jakarta office.",
});

export const MEETING_KICKOFF = playbook({
  id: fixtureId("pb-meeting-kickoff"),
  topic: "Atlas client kickoff meeting",
  information:
    "The Atlas client kickoff is on Tuesday 25 August at 09:30 in Sentosa Hall, Bandung office.",
});

export const CANCEL_PAYMENT = playbook({
  id: fixtureId("pb-cancel-payment"),
  topic: "Cancelling a payment for the Atlas offsite",
  information:
    "To cancel a payment for the Atlas offsite, the sender cancels it at https://pay.example.com/cancel with the booking reference within 24 hours of paying. The money returns to the original card in 5 to 7 working days. There is no fee.",
});

export const CANCEL_RESERVATION = playbook({
  id: fixtureId("pb-cancel-reservation"),
  topic: "Cancelling a reservation for the Atlas offsite",
  information:
    "To cancel a room reservation for the Atlas offsite, the sender emails reservations@hotel.example with the booking reference at least 24 hours before check-in. A later cancellation costs one night's rate.",
});

export const SUPPORT_HOURS = playbook({
  id: fixtureId("pb-support-hours"),
  topic: "Atlas support hours",
  information: [
    "## Support hours",
    "",
    "- **Monday to Friday:** 08:00 to 18:00 Jakarta time",
    "- **Saturday:** 09:00 to 12:00 Jakarta time",
    "- **Sunday:** closed",
    "",
    "Outside these hours, open a ticket at [the help desk](https://help.example.com/atlas).",
  ].join("\n"),
});

export const ONBOARDING = playbook({
  id: fixtureId("pb-onboarding"),
  topic: "Atlas onboarding for new members",
  information: [
    "# Onboarding",
    "",
    "A new member of Atlas does these steps in order:",
    "",
    "1. Ask the team lead for access to the **Atlas repository**.",
    "2. Read the [engineering handbook][handbook] before the first stand-up.",
    "3. Join the `#atlas-team` channel.",
    "",
    "[handbook]: https://handbook.example.com/engineering",
  ].join("\n"),
});
