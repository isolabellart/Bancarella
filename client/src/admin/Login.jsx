import React, { useState } from "react";
import api from "../services/api.js";
import { useNavigate } from "react-router-dom";
import AsyncButton from "../components/AsyncButton.jsx";
import { useAdminI18n } from "./i18n.jsx";

export default function Login() {
  const [pin, setPin] = useState("");
  const [second,setSecond]=useState(false);
  const nav = useNavigate();
  const { t } = useAdminI18n();

  async function submit() {
    try {
      const {data}=await api.post(second?"/admin/second":"/admin/login",second?{code:pin.trim()}:{pin});
      setPin("");
      if(data.second){setSecond(true);return;}
      nav("/admin/dashboard");
    } catch (e) {
      setPin("");
      alert(t("Accesso negato. Verifica le credenziali o riprova più tardi.","Access denied. Check credentials or try later."));
    }
  }

  return (
    <div className="admin-login-panel max-w-sm mx-auto mt-16 rounded-3xl p-6 bg-slate-900 ring-1 ring-white/10">
      <div className="text-lg font-semibold mb-2">
        {t("Accesso Amministratore", "Admin Login")}
      </div>
      <input
        type="password" autoComplete={second?"one-time-code":"current-password"}
        aria-label={second?t("Codice o codice di recupero","Code or recovery code"):"PIN"}
        value={pin} onChange={e=>setPin(e.target.value)}
        placeholder={second?t("Codice o codice di recupero","Code or recovery code"):t("PIN o password","PIN or password")}
        className="admin-login-pin w-full px-4 py-3 rounded-2xl bg-slate-950 ring-1 ring-white/10"
        onKeyDown={e=>e.key==="Enter" && submit()}
      />
      {second && <button className="mt-2" onClick={()=>{setSecond(false);setPin("")}}>{t("Torna al PIN","Back to PIN")}</button>}
      <AsyncButton className="admin-login-submit mt-4" onClick={submit} busyText={t("Verifico PIN...", "Checking PIN...")}>
        {t("Accedi", "Sign in")}
      </AsyncButton>
    </div>
  );
}
