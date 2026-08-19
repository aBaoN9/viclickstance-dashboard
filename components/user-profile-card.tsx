import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ShieldCheck, Users } from "lucide-react";

export function UserProfileCard() {
  return (
    <Card className="p-5">
      <h3 className="text-base font-bold text-slate-900">Thông tin của tôi</h3>
      <div className="mt-5 grid justify-items-center text-center">
        <div className="grid h-24 w-24 place-items-center rounded-full bg-blue-100 text-5xl">👨🏻‍💼</div>
        <Badge className="mt-3 gap-1 bg-emerald-50 text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Online</Badge>
        <strong className="mt-3 text-lg text-primary">Gia Bảo</strong>
        <p className="text-xs font-semibold text-slate-500">PROJECT_MANAGER</p>
      </div>
      <div className="mt-5 grid gap-3 border-t pt-4 text-sm text-slate-700">
        <p className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-slate-400" /> Vai trò: PROJECT_MANAGER</p>
        <p className="flex items-center gap-2"><Users className="h-4 w-4 text-slate-400" /> Nhóm: Ban quản lý dự án</p>
      </div>
      <Button className="mt-5 w-full">Xem hồ sơ cá nhân</Button>
    </Card>
  );
}
