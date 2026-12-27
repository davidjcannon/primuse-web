// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from 'node:url';
import { createApp } from './http.ts';
const base=process.env.NAVIDROME_URL;
if (!base) throw new Error('NAVIDROME_URL is required');
const port=Number(process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('Invalid PORT');
const mappingValues=[process.env.METADATA_SOURCE_PREFIX,process.env.METADATA_MOUNT_ROOT,process.env.METADATA_NAVIDROME_USER];
if(mappingValues.some(Boolean)&&!mappingValues.every(Boolean))throw Error('Set all three METADATA mapping variables or none');
const pathMapping=mappingValues.every(Boolean)?{sourcePrefix:mappingValues[0]!,mountRoot:mappingValues[1]!,username:mappingValues[2]!}:undefined;
const writeEnabled=process.env.METADATA_WRITE_ENABLED==='1';
if(writeEnabled&&(process.platform!=='linux'||!pathMapping||process.env.METADATA_TAG_PREVIEW!=='1'||!process.env.METADATA_BACKUP_ROOT))throw Error('Tag saving requires Linux, tag preview, mapping and METADATA_BACKUP_ROOT');
const server=createApp({navidromeURL:base,pathMapping,tagBackupRoot:writeEnabled?process.env.METADATA_BACKUP_ROOT:undefined,tagPreview:process.env.METADATA_TAG_PREVIEW==='1',canvasBridgeURL:process.env.CANVAS_BRIDGE_LOOKUP_URL,secureCookie:process.env.INSECURE_HTTP !== '1',frontendRoot:fileURLToPath(new URL('../../dist/',import.meta.url))});
server.requestTimeout=30_000;
server.headersTimeout=10_000;
server.listen(port,'0.0.0.0',()=>console.log('Web server ready on port '+port));
