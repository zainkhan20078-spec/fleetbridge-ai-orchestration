import { Empty, Panel } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import type { listShifts } from "@/lib/audit/queries";
import { formatUsd } from "@/lib/money";
import { formatShortDateTime } from "@/lib/time";

export function ShiftsPanel({ shifts }: { shifts: Awaited<ReturnType<typeof listShifts>> }) {
  return (
    <Panel title="Shifts" bodyClassName="">
      {shifts.length === 0 ? (
        <Empty title="No shifts yet" body="Completed shifts are listed here as drivers finish them." />
      ) : (
        <TableScroll label="Shifts">
          <table className="data-table">
            <thead>
              <tr>
                <th>Driver</th>
                <th>Completed</th>
                <th className="num">Trips</th>
                <th className="num">Revenue</th>
                <th>Incidents</th>
              </tr>
            </thead>
            <tbody>
              {shifts.map((shift) => (
                <tr key={shift.id}>
                  <td className="whitespace-nowrap">
                    <span className="font-semibold">{shift.driverName ?? shift.driverId}</span>
                    <span className="block font-mono text-[13px] text-slate">{shift.driverId}</span>
                  </td>
                  <td className="whitespace-nowrap">{formatShortDateTime(shift.completedAt)}</td>
                  <td className="num">{shift.tripsCompleted}</td>
                  <td className="num whitespace-nowrap">{formatUsd(shift.totalRevenue)}</td>
                  <td className="min-w-[220px]">
                    {shift.incidentFlags.length === 0 ? (
                      <span className="text-slate">None</span>
                    ) : (
                      <ul className="font-semibold text-lamp-ink">
                        {shift.incidentFlags.map((flag) => (
                          <li key={flag}>{flag}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}
