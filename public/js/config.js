// En la web el API está en el mismo servidor (apiBase vacío).
// En el APK, el workflow de GitHub Actions sobrescribe este archivo con la URL de Northflank.
window.LNW_CONFIG = { apiBase: '', version: 'web' };
