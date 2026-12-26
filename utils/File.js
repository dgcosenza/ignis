const fs = require('fs');

class File {
  constructor(path) {
    this.path = path;
    this.content = null;
  }

  read() {
    try {
      const content = fs.readFileSync(this.path, { encoding: 'utf-8' });
      this.content = content;
      return this.content;
    } catch (err) {
      return err.message;
    }
  }

  write(data, isJSON, options) {
    this.content = data;
    fs.writeFileSync(
      this.path,
      isJSON ? JSON.stringify(this.content) : this.content,
      options
    );
    if (options && typeof options.mode === 'number') {
      fs.chmodSync(this.path, options.mode);
    }
  }
}

module.exports = File;
