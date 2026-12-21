import TeacherSidebar from "@/components/TeacherSidebar";

export default function TeacherLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="flex bg-slate-50 min-h-screen">
            <TeacherSidebar />
            <div className="flex-grow ml-64 min-h-screen">
                <header className="h-16 bg-white border-b border-slate-100 flex items-center justify-between px-8 sticky top-0 z-30">
                    <h2 className="font-heading font-medium text-slate-400 uppercase tracking-widest text-[10px]">Portal / Teacher Dashboard</h2>
                    <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Assigned Staff Session</div>
                </header>
                <main className="p-8">
                    {children}
                </main>
            </div>
        </div>
    );
}
