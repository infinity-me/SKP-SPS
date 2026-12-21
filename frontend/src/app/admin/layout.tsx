import OfficeShell from "@/components/office/OfficeShell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <OfficeShell>{children}</OfficeShell>;
}
