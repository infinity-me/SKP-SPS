import TeacherSidebar from "@/components/TeacherSidebar";

export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex bg-slate-50 min-h-screen overflow-x-clip">
      <TeacherSidebar />
      <div className="flex-1 lg:ml-64 min-h-screen min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between pl-16 pr-4 lg:px-8 sticky top-0 z-30">
          <h2 className="font-heading font-semibold text-slate-600 text-xs sm:text-sm uppercase tracking-wider truncate">
            SKP Teacher Workspace
          </h2>
          <span className="text-xs font-semibold text-slate-500 hidden sm:inline">
            Assigned Staff Session
          </span>
        </header>
        <main className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto">{children}</main>
      </div>
    </div>
  );
}
