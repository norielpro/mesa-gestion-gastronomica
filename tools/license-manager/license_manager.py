#!/usr/bin/env python3
"""Generador privado de licencias offline para Contabilidad MenuCraft.
La clave privada se suministra mediante MENUCRAFT_LICENSE_PRIVATE_KEY y nunca se publica en el repositorio.
Requiere: pip install cryptography
"""
import os, json, uuid, base64, tkinter as tk
from tkinter import ttk, filedialog, messagebox
from datetime import date, timedelta
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization

PRODUCT = "Contabilidad MenuCraft"

def get_private_key():
    encoded = os.environ.get("MENUCRAFT_LICENSE_PRIVATE_KEY", "").strip()
    if not encoded:
        raise RuntimeError("No se encontró MENUCRAFT_LICENSE_PRIVATE_KEY. Configura tu clave privada antes de generar licencias.")
    raw = base64.b64decode(encoded, validate=True)
    return Ed25519PrivateKey.from_private_bytes(raw)

class LicenseManager(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("MenuCraft License Manager")
        self.geometry("760x720")
        self.minsize(650,620)
        self.configure(bg="#f2f6f3")
        self.request = None
        self.customer = tk.StringVar()
        self.kind = tk.StringVar(value="permanent")
        self.days = tk.StringVar(value="30")
        self.build_ui()

    def build_ui(self):
        outer=ttk.Frame(self,padding=22); outer.pack(fill="both",expand=True)
        ttk.Label(outer,text="MENUCRAFT · LICENSE MANAGER",font=("Segoe UI",10,"bold")).pack(anchor="w")
        ttk.Label(outer,text="Generador de licencias offline",font=("Segoe UI",22,"bold")).pack(anchor="w",pady=(8,4))
        ttk.Label(outer,text="Pega la solicitud que recibiste del cliente. La licencia quedará vinculada a su PC.",wraplength=680).pack(anchor="w",pady=(0,12))
        ttk.Label(outer,text="1. Código de solicitud del cliente").pack(anchor="w")
        self.request = tk.Text(outer, height=8, font=("Consolas",10), wrap="word")\n        self.request.pack(fill="x",pady=(5,12))
        row=ttk.Frame(outer);row.pack(fill="x",pady=4)
        ttk.Label(row,text="Nombre del negocio / cliente").pack(side="left")
        ttk.Entry(row,textvariable=self.customer,width=42).pack(side="right",fill="x",expand=True,padx=(12,0))
        ttk.Label(outer,text="2. Modalidad").pack(anchor="w",pady=(12,4))
        modes=ttk.Frame(outer);modes.pack(fill="x")
        ttk.Radiobutton(modes,text="Permanente (sin vencimiento)",variable=self.kind,value="permanent",command=self.toggle_days).pack(side="left")
        ttk.Radiobutton(modes,text="Suscripción (con vencimiento)",variable=self.kind,value="subscription",command=self.toggle_days).pack(side="left",padx=18)
        self.days_row=ttk.Frame(outer);self.days_row.pack(fill="x",pady=8)
        ttk.Label(self.days_row,text="Duración en días:").pack(side="left")
        ttk.Combobox(self.days_row,textvariable=self.days,values=("30","90","180","365"),state="readonly",width=10).pack(side="left",padx=10)
        ttk.Label(outer,text="3. Generar archivo firmado").pack(anchor="w",pady=(16,4))
        ttk.Button(outer,text="GENERAR LICENCIA .license",command=self.generate).pack(fill="x",ipady=8)
        self.status=ttk.Label(outer,text="La clave privada permanece en tu PC. No compartas este generador.",wraplength=680)
        self.status.pack(anchor="w",pady=14)
        self.toggle_days()

    def toggle_days(self):
        state="normal" if self.kind.get()=="subscription" else "disabled"
        for child in self.days_row.winfo_children():
            try: child.configure(state=state)
            except tk.TclError: pass

    def generate(self):
        try:
            req=json.loads(self.request.get("1.0","end").strip())
            if req.get("product") != PRODUCT or not req.get("machine_id"):
                raise ValueError("La solicitud no corresponde a MenuCraft o no contiene el identificador del equipo.")
            customer=self.customer.get().strip()
            if not customer: raise ValueError("Escribe el nombre del negocio o cliente.")
            today=date.today()
            expiry=None
            if self.kind.get()=="subscription":
                days=int(self.days.get())
                if days not in (30,90,180,365): raise ValueError("Duración no permitida.")
                expiry=(today+timedelta(days=days)).isoformat()
            payload={
                "product":PRODUCT,
                "license_id":str(uuid.uuid4()),
                "customer":customer,
                "machine_id":str(req["machine_id"]),
                "license_type":self.kind.get(),
                "issued_at":today.isoformat(),
                "expires_at":expiry
            }
            raw=json.dumps(payload,ensure_ascii=False,separators=(",",":")).encode("utf-8")
            signature=get_private_key().sign(raw)
            envelope={"payload":payload,"signature":base64.b64encode(signature).decode("ascii")}
            target=filedialog.asksaveasfilename(defaultextension=".license",initialfile="MenuCraft-"+customer.replace(" ","-")+".license",filetypes=[("Licencia MenuCraft","*.license")])
            if not target:return
            with open(target,"w",encoding="utf-8") as f: json.dump(envelope,f,ensure_ascii=False,indent=2)
            self.status.configure(text="Licencia generada correctamente: "+target)
            messagebox.showinfo("MenuCraft","Licencia generada. Envíala al cliente por WhatsApp o correo.")
        except Exception as e:
            messagebox.showerror("No se pudo generar la licencia",str(e))

if __name__=="__main__":
    try:
        app=LicenseManager();app.mainloop()
    except Exception as e:
        messagebox.showerror("MenuCraft License Manager",str(e))
