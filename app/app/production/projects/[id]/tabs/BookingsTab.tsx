import BookingsSection from "./bookings/BookingsSection";
import type { CreatedBooking } from "./bookings/BookPersonForm";

export default function BookingsTab({
  projectId,
  onCreated,
}: {
  projectId: string;
  onCreated?: (booking: CreatedBooking) => void;
}) {
  return <BookingsSection projectId={projectId} onCreated={onCreated} />;
}
