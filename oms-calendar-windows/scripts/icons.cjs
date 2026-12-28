const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
(async()=>{
  const dir=path.join(__dirname,'../assets'),source=path.join(dir,'icon.svg');
  await sharp(source).resize(256,256).png().toFile(path.join(dir,'icon.png'));
  const sizes=[16,24,32,48,64,128,256],images=await Promise.all(sizes.map(n=>sharp(source).resize(n,n).png().toBuffer()));
  const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);let offset=header.length;
  images.forEach((png,i)=>{const j=6+16*i;header[j]=header[j+1]=sizes[i]%256;header.writeUInt16LE(1,j+4);header.writeUInt16LE(32,j+6);header.writeUInt32LE(png.length,j+8);header.writeUInt32LE(offset,j+12);offset+=png.length;});
  fs.writeFileSync(path.join(dir,'icon.ico'),Buffer.concat([header,...images]));
})().catch(e=>{console.error(e);process.exit(1)});
