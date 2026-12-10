export interface ApiKeyItem {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  created_at: string;
}

export type SnippetLanguage = "curl" | "powershell" | "python" | "folders";
export type CurlSnippetMode = "standard" | "tamperProof";
export type ApiKeysSubTab = "keys" | "snippets";

export interface ConfirmAction {
  type: "revoke" | "rotate" | "revokeAll";
  keyId?: string;
  keyName?: string;
}

export const KEY_NAME_PRESETS = [
  "MacBook Terminal",
  "CI/CD Pipeline",
  "Production Server",
  "GitHub Actions",
  "Local Dev",
];

export function getMaskedKey(raw: string): string {
  if (raw.length <= 12) return "****************";
  const prefix = raw.slice(0, 8);
  const suffix = raw.slice(-4);
  return `${prefix}********************************${suffix}`;
}

export function buildSnippets(origin: string, token: string) {
  const sampleCurl = `curl -X POST "${origin}/api/v1/upload" \\
  -H "Authorization: Bearer ${token}" \\
  -F "file=@/path/to/document.pdf" \\
  -F "expiry=30d"`;

  const secureSha256Curl = `# 1. Calculate SHA-256 hash
HASH=$(sha256sum document.pdf | awk '{print $1}')

# 2. Upload with cryptographic anti-tamper header
curl -X POST "${origin}/api/v1/upload" \\
  -H "Authorization: Bearer ${token}" \\
  -H "X-Content-SHA256: $HASH" \\
  -F "file=@document.pdf" \\
  -F "expiry=30d"`;

  const samplePowerShell = `$headers = @{
    Authorization = "Bearer ${token}"
}
$form = @{
    file = Get-Item "C:\\path\\to\\document.pdf"
    expiry = "30d"
}
$response = Invoke-RestMethod -Uri "${origin}/api/v1/upload" -Method Post -Headers $headers -Form $form
$response | ConvertTo-Json -Depth 4`;

  const samplePython = `import requests

url = "${origin}/api/v1/upload"
headers = {"Authorization": "Bearer ${token}"}
files = {"file": open("document.pdf", "rb")}
data = {"expiry": "30d"}

response = requests.post(url, headers=headers, files=files, data=data)
print(response.json())`;

  const sampleFolders = `# 1. Create a nested folder programmatically
curl -X POST "${origin}/api/v1/folders" \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"path": "reports/q4-audit", "description": "Quarterly audit docs"}'

# 2. Upload directly into the folder
curl -X POST "${origin}/api/v1/upload" \\
  -H "Authorization: Bearer ${token}" \\
  -F "file=@audit.pdf" \\
  -F "folder=reports/q4-audit"`;

  return {
    sampleCurl,
    secureSha256Curl,
    samplePowerShell,
    samplePython,
    sampleFolders,
  };
}
