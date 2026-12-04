#!/bin/sh
# Writes runtime config for the SPA, so one image works with any Reverb key.
set -eu
key=$(printf '%s' "${REVERB_APP_KEY:-}" | sed 's/[^A-Za-z0-9_-]//g')
# Test data for smart switches until the backend supports them (src/api/mockSwitches.js).
mock=$([ "${MOCK_SWITCHES:-false}" = "true" ] && echo true || echo false)
printf 'window.__ENV__ = { REVERB_APP_KEY: "%s", MOCK_SWITCHES: "%s" };\n' "$key" "$mock" > /usr/share/nginx/html/env.js
