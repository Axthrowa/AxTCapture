import fs from 'fs';
import path from 'path';

// Valid 32x32 cyan-indigo gradient PNG with alpha
// Using base64 encoded PNG
const iconBase64 = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAABmJLR0QA/wD/AP+gvaeTAAAAZklEQVRYhe3WMQqAMBCE4Z+381re/2y0USstbQQREbxFGBjYzb4dZJmZq9XW2gO44YV7A664oU/ACs/4fQFrvOH3BXzwicd3wA17fD8BN+zx+QRc8IS/J6DCHf7/ASp84/cJqLDCW1vO/QO8Vnfx00HqYgAAAABJRU5ErkJggg==";

const target = path.resolve('c:/Users/Axthrowa/Desktop/Projeler/axt-capture/desktop/icon.png');
fs.writeFileSync(target, Buffer.from(iconBase64, 'base64'));
console.log('Icon written to:', target);
