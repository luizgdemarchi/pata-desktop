#![cfg(unix)]
use std::fs;
use std::os::unix::fs::PermissionsExt;

#[test]
fn native_protocol_filters_titles_and_checks_window_identity() {
    let directory = std::env::temp_dir().join(format!("pata-preview-test-{}", std::process::id()));
    fs::create_dir(&directory).unwrap();
    let driver = directory.join("fake-driver");
    fs::write(&driver, r#"#!/bin/sh
set -eu
test "$CUA_DRIVER_RS_TELEMETRY_ENABLED" = false
test "$CUA_DRIVER_RS_UPDATE_CHECK" = false
read -r init
echo '{"id":1,"result":{}}'
read -r ready
case "$ready" in *notifications/initialized*) ;; *) exit 1;; esac
read -r list
case "$list" in *list_windows*) ;; *) exit 1;; esac
echo '{"id":2,"result":{"structuredContent":{"windows":[{"window_id":9,"pid":10,"title":"privado","app_name":"Editor"}]}}}'
read -r shot
case "$shot" in *get_window_state*) ;; *) exit 1;; esac
echo '{"id":3,"result":{"content":[{"type":"image","mimeType":"image/png","data":"invalid"}]}}'
"#).unwrap();
    fs::set_permissions(&driver, fs::Permissions::from_mode(0o700)).unwrap();
    let list = pata_core::capture(&driver, None).unwrap();
    let rows: serde_json::Value = serde_json::from_str(list["text"].as_str().unwrap()).unwrap();
    assert_eq!(rows, serde_json::json!([{"app":"Editor","window":9}]));
    assert!(pata_core::capture(&driver, Some(1)).is_err());
    assert!(pata_core::capture(&driver, Some(9)).is_err());
    fs::remove_file(driver).unwrap();
    fs::remove_dir(directory).unwrap();
}
