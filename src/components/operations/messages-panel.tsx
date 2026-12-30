import { Empty, Panel } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import type { listCommunications } from "@/lib/audit/queries";
import { formatShortDateTime } from "@/lib/time";

export function MessagesPanel({ messages }: { messages: Awaited<ReturnType<typeof listCommunications>> }) {
  const minutes = (seconds: number): string => `${Math.round(seconds / 60)} min`;

  return (
    <Panel title="Messages" bodyClassName="">
      {messages.length === 0 ? (
        <Empty title="No messages yet" body="Customer emails and call transcripts are listed here." />
      ) : (
        <TableScroll label="Messages">
          <table className="data-table">
            <thead>
              <tr>
                <th>Received</th>
                <th>From</th>
                <th>By</th>
                <th>Message</th>
                <th className="num">Reply time</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((message) => (
                <tr key={message.id}>
                  <td className="whitespace-nowrap">{formatShortDateTime(message.receivedAt)}</td>
                  <td className="min-w-[140px] font-semibold">{message.customerName}</td>
                  <td>{message.channel === "phone" ? "Phone" : "Email"}</td>
                  <td className="min-w-[280px]">
                    <span className="line-clamp-2 max-w-[68ch]">{message.content}</span>
                  </td>
                  <td className="num whitespace-nowrap">{minutes(message.responseTimeSeconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}
