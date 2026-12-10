{{/*
Expand the name of the chart.
*/}}
{{- define "genyxo.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "genyxo.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "genyxo.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
app.kubernetes.io/name: {{ include "genyxo.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: genyxo-platform
{{- end }}

{{/*
Selector labels
*/}}
{{- define "genyxo.selectorLabels" -}}
app.kubernetes.io/name: {{ include "genyxo.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Resolve image reference with optional immutable digest
*/}}
{{- define "genyxo.image" -}}
{{- if .digest -}}
{{- printf "%s@%s" .repository .digest -}}
{{- else -}}
{{- printf "%s:%s" .repository .tag -}}
{{- end -}}
{{- end }}

{{- define "genyxo.secretName" -}}
{{- .Values.secrets.existingSecret | default (printf "%s-secrets" (include "genyxo.fullname" .)) -}}
{{- end }}

{{/* Shared data for the workload configuration and its earlier migration hook. */}}
{{- define "genyxo.configData" -}}
{{- $defaults := dict
  "NODE_ENV" "production"
  "PORT" (toString .Values.backend.service.port)
  "DB_LOGGING" "false"
  "UV_THREADPOOL_SIZE" "16"
  "NODE_OPTIONS" "--max-old-space-size=1024"
-}}
{{- $merged := merge (deepCopy (.Values.config | default dict)) $defaults -}}
{{- range $key := keys $merged | sortAlpha }}
{{ $key }}: {{ index $merged $key | toString | quote }}
{{- end }}
{{- end }}

{{/* Validate managed secrets during rendering, before Helm/Argo changes resources. */}}
{{- define "genyxo.secretData" -}}
{{- range $key := list "JWT_SECRET" "WEBHOOK_SECRET" "MYSQLUSER" "MYSQLPASSWORD" "REDISPASSWORD" -}}
{{- $raw := index $.Values.secrets $key -}}
{{- $value := required (printf "secrets.%s is required when secrets.existingSecret is empty" $key) ($raw | toString | trim) -}}
{{- if regexMatch "(?i)^(change_me_|replace-with-|your-|super_secure)" $value -}}
{{- fail (printf "secrets.%s must not contain an example credential" $key) -}}
{{- end -}}
{{- if and (eq $key "JWT_SECRET") (lt (len $value) 32) -}}
{{- fail "secrets.JWT_SECRET must be at least 32 characters" -}}
{{- end -}}
{{- end -}}
{{- range $key, $raw := .Values.secrets -}}
{{- if and (ne $key "existingSecret") (ne $key "MYSQL_ROOT_PASSWORD") -}}
{{- $val := $raw | toString | trim -}}
{{- if ne $val "" }}
{{ $key }}: {{ $val | quote }}
{{- end }}
{{- end }}
{{- end }}
{{- end }}
