export default function PersonName({ person, fallbackId }) {
  const name = person?.full_name?.trim();

  return (
    <span>
      {name ||
        (fallbackId
          ? `ไม่พบข้อมูลพนักงาน (${String(fallbackId).slice(0, 8)}…)`
          : 'ไม่ระบุ')}

      {person?.position ? (
        <small className="request-person-sub">
          {person.position}
        </small>
      ) : null}
    </span>
  );
}
