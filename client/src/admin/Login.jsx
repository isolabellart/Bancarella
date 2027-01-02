import React, { useState } from "react";
import api from "../services/api.js";
import { useNavigate } from "react-router-dom";
import AsyncButton from "../components/AsyncButton.jsx";
import { useAdminI18n } from "./i18n.jsx";

export default function Login() {
  const [pin, setPin] = useState("");
  const [second,setSecond]=useState(false);
  const [recovery,setRecovery]=useState(false);
  const otp = second && !recovery;
  const nav = useNavigate();
  const { t } = useAdminI18n();

  async function submit() {
    if (otp && !/^\d{6}$/.test(pin)) return;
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
        key={second ? recovery ? "recovery" : "totp" : "pin"}
        type={otp?"text":"password"}
        autoComplete={otp?"one-time-code":recovery?"off":"current-password"}
        inputMode={otp?"numeric":undefined}
        autoCapitalize="none" spellCheck={false}
        aria-label={otp?t("Codice 2FA","2FA code"):recovery?t("Codice di recupero","Recovery code"):"PIN"}
        value={pin} onChange={e=>{
          const value=otp ? e.target.value.replace(/\s/g,"") : e.target.value;
          if (!otp || /^\d{0,6}$/.test(value)) setPin(value);
        }}
        onPaste={otp ? e=>{
          e.preventDefault();
          const value=e.clipboardData.getData("text").replace(/\s/g,"");
          if (/^\d{6}$/.test(value)) setPin(value);
        } : undefined}
        placeholder={otp?t("Codice 2FA","2FA code"):recovery?t("Codice di recupero","Recovery code"):t("PIN o password","PIN or password")}
        className="admin-login-pin w-full px-4 py-3 rounded-2xl bg-slate-950 ring-1 ring-white/10"
        onKeyDown={e=>e.key==="Enter" && submit()}
      />
      {second && <div className="mt-2 flex justify-between">
        <button type="button" onClick={()=>{setSecond(false);setRecovery(false);setPin("")}}>{t("Torna al PIN","Back to PIN")}</button>
        <button type="button" onClick={()=>{setRecovery(!recovery);setPin("")}}>
          {recovery?t("Usa codice 2FA","Use 2FA code"):t("Usa codice di recupero","Use recovery code")}
        </button>
      </div>}
      <AsyncButton className="admin-login-submit mt-4" onClick={submit} busyText={second?t("Verifico…","Checking…"):t("Verifico PIN...", "Checking PIN...")}>
        {t("Accedi", "Sign in")}
      </AsyncButton>
    </div>
  );
}
