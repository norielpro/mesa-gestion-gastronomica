use base64::{engine::general_purpose::STANDARD, Engine};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, time::{SystemTime, UNIX_EPOCH}};
use tauri::Manager;

const PRODUCT: &str = "Contabilidad MenuCraft";
const PUBLIC_KEY_B64: &str = "+CkYyNHxO85DRR9RevI7WDJ46KBI2JOeOtlzZqA+lBQ=";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LicensePayload {
    pub product: String,
    pub license_id: String,
    pub customer: String,
    pub machine_id: String,
    pub license_type: String,
    pub issued_at: String,
    pub expires_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct LicenseEnvelope {
    payload: LicensePayload,
    signature: String,
}

#[derive(Debug, Serialize)]
struct ActivationRequest {
    product: String,
    machine_id: String,
    computer_name: String,
}

#[derive(Debug, Serialize)]
pub struct LicenseStatus {
    pub activated: bool,
    pub customer: Option<String>,
    pub license_type: Option<String>,
    pub expires_at: Option<String>,
    pub reason: Option<String>,
}

fn license_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| format!("No se pudo localizar la carpeta de MenuCraft: {e}"))?;
    Ok(dir.join("license.license"))
}

#[cfg(windows)]
fn machine_id() -> Result<String, String> {
    use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = hklm.open_subkey("SOFTWARE\\Microsoft\\Cryptography")
        .map_err(|e| format!("No se pudo identificar esta computadora: {e}"))?;
    let id: String = key.get_value("MachineGuid")
        .map_err(|e| format!("No se pudo leer el identificador de Windows: {e}"))?;
    if id.trim().is_empty() { return Err("Windows no devolvió un identificador de equipo válido.".into()); }
    Ok(id.trim().to_ascii_lowercase())
}

#[cfg(not(windows))]
fn machine_id() -> Result<String, String> {
    Err("La activación de MenuCraft está disponible en Windows.".into())
}

fn computer_name() -> String {
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| "PC-WINDOWS".into())
}

pub fn license_request() -> Result<String, String> {
    let request = ActivationRequest { product: PRODUCT.into(), machine_id: machine_id()?, computer_name: computer_name() };
    serde_json::to_string_pretty(&request).map_err(|e| format!("No se pudo generar la solicitud: {e}"))
}

fn public_key() -> Result<VerifyingKey, String> {
    let bytes = STANDARD.decode(PUBLIC_KEY_B64).map_err(|_| "La clave pública de MenuCraft no es válida.".to_string())?;
    let raw: [u8; 32] = bytes.try_into().map_err(|_| "La clave pública de MenuCraft tiene una longitud incorrecta.".to_string())?;
    VerifyingKey::from_bytes(&raw).map_err(|_| "No se pudo cargar la clave pública de MenuCraft.".to_string())
}

fn verify_license(json: &str, expected_machine: &str) -> Result<LicensePayload, String> {
    let envelope: LicenseEnvelope = serde_json::from_str(json).map_err(|_| "El archivo de licencia está dañado o no tiene el formato correcto.".to_string())?;
    if envelope.payload.product != PRODUCT { return Err("Esta licencia no corresponde a Contabilidad MenuCraft.".into()); }
    if envelope.payload.machine_id != expected_machine { return Err("Esta licencia fue emitida para otra computadora.".into()); }
    if envelope.payload.customer.trim().is_empty() || envelope.payload.license_id.trim().is_empty() {
        return Err("La licencia no contiene los datos obligatorios del cliente.".into());
    }
    match envelope.payload.license_type.as_str() {
        "permanent" if envelope.payload.expires_at.is_none() => {},
        "subscription" if envelope.payload.expires_at.is_some() => {},
        _ => return Err("La modalidad de licencia no es válida.".into()),
    }
    let key = public_key()?;
    let signature_bytes = STANDARD.decode(envelope.signature).map_err(|_| "La firma de la licencia no es válida.".to_string())?;
    let signature = Signature::from_slice(&signature_bytes).map_err(|_| "La firma de la licencia está dañada.".to_string())?;
    let payload_bytes = serde_json::to_vec(&envelope.payload).map_err(|e| e.to_string())?;
    key.verify(&payload_bytes, &signature).map_err(|_| "La licencia no fue emitida por MenuCraft o ha sido modificada.".to_string())?;
    if let Some(expiry) = &envelope.payload.expires_at {
        if expiry.as_str() < current_date_utc().as_str() { return Err(format!("La licencia venció el {expiry}. Solicita una renovación.")); }
    }
    Ok(envelope.payload)
}

fn current_date_utc() -> String {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64;
    let z = seconds / 86400 + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe/1460 + doe/36524 - doe/146096) / 365;
    let mut year = yoe + era * 400;
    let doy = doe - (365*yoe + yoe/4 - yoe/100);
    let mp = (5*doy + 2) / 153;
    let day = doy - (153*mp + 2)/5 + 1;
    let month = mp + if mp < 10 { 3 } else { -9 };
    year += if month <= 2 { 1 } else { 0 };
    format!("{year:04}-{month:02}-{day:02}")
}

pub fn license_status(app: &tauri::AppHandle) -> LicenseStatus {
    let path = match license_path(app) {
        Ok(path) => path,
        Err(error) => return LicenseStatus { activated:false, customer:None, license_type:None, expires_at:None, reason:Some(error) }
    };
    let result = fs::read_to_string(path).map_err(|_| "Esta instalación todavía no está activada.".to_string())
        .and_then(|json| verify_license(&json, &machine_id()?));
    match result {
        Ok(payload) => LicenseStatus { activated:true, customer:Some(payload.customer), license_type:Some(payload.license_type), expires_at:payload.expires_at, reason:None },
        Err(reason) => LicenseStatus { activated:false, customer:None, license_type:None, expires_at:None, reason:Some(reason) }
    }
}

pub fn is_licensed(app: &tauri::AppHandle) -> bool {
    license_status(app).activated
}

pub fn activate_license(app: &tauri::AppHandle, json: &str) -> Result<(), String> {
    let payload = verify_license(json, &machine_id()?)?;
    let path = license_path(app)?;
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| format!("No se pudo preparar la carpeta de licencia: {e}"))?; }
    fs::write(path, json.as_bytes()).map_err(|e| format!("No se pudo guardar la licencia: {e}"))?;
    println!("MenuCraft activado para {}", payload.customer);
    Ok(())
}
