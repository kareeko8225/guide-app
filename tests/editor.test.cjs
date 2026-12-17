const {test}=require('node:test');for(const [name,fn] of require('./cases.js'))test(name,fn);
