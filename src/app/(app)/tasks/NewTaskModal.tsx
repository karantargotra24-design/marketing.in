"use client";
import { Modal } from "@/ui/forms";
import { AddTaskForm } from "../leads/[id]/LeadPanels";
export function NewTaskModal({ staff, me }: { staff: { id: string; name: string }[]; me: string }) {
  return <Modal trigger="New task" title="New task">{() => <div className="-m-4"><AddTaskForm leadId="" staff={staff} me={me} /></div>}</Modal>;
}
