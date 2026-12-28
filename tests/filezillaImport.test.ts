import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFileZillaXml } from '../electron/services/filezillaImport';

test('parseFileZillaXml parses FTPS/SFTP sites safely and ignores DOCTYPE/ENTITY', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
<FileZilla3>
  <Servers>
    <Server>
      <Host>sftp.example.com</Host>
      <Port>2222</Port>
      <Protocol>1</Protocol>
      <User>deploy</User>
      <Pass encoding="base64">c2VjcmV0MTIz</Pass>
      <Name>Prod &amp; API</Name>
      <LocalDir>C:\\Projects\\api</LocalDir>
      <RemoteDir>1 0 3 var 3 www</RemoteDir>
    </Server>
    <Server>
      <Host>ftps.example.com</Host>
      <Port>21</Port>
      <Protocol>4</Protocol>
      <User>web</User>
      <Name>FTPS Host</Name>
    </Server>
  </Servers>
</FileZilla3>`;

  const parsed = parseFileZillaXml(xml);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].protocol, 'sftp');
  assert.equal(parsed[0].name, 'Prod & API');
  assert.equal(parsed[0].port, 2222);
  assert.equal(parsed[0].remoteRoot, '/var/www');
  assert.equal(parsed[0].plainPassword, 'secret123');
  assert.equal(parsed[1].protocol, 'ftps-explicit');
  assert.equal(parsed[1].hasPassword, false);
});
