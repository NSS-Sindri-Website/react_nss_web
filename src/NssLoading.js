import React from 'react';
export default function NssLoading({label='Loading records...'}){return <div className="nss-loading" role="status" aria-live="polite" aria-busy="true"><span className="nss-loading-ring" aria-hidden="true"/><span>{label}</span></div>;}
