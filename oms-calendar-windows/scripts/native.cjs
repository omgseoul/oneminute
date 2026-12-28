'use strict';
const {spawnSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
function compiler(){const root=process.env.WINDIR||'C:\\Windows';for(const dir of ['Framework64','Framework']){const p=path.join(root,'Microsoft.NET',dir,'v4.0.30319','csc.exe');if(fs.existsSync(p))return p;}throw Error('Windows .NET Framework compiler not found');}
function compile(source,destination){const r=spawnSync(compiler(),['/nologo','/optimize+','/target:exe','/platform:anycpu','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',`/out:${destination}`,source],{stdio:'inherit',windowsHide:true});if(r.error)throw r.error;if(r.status!==0)throw Error('Windows helper compilation failed');}
if(require.main===module){if(process.platform!=='win32')throw Error('Build this helper on Windows');compile(path.resolve(__dirname,'../native/DesktopHelper.cs'),path.resolve(__dirname,'../native/desktop-helper.exe'));}
module.exports={compile};
