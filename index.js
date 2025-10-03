const mineflayer = require('mineflayer');
const Movements = require('mineflayer-pathfinder').Movements;
const pathfinder = require('mineflayer-pathfinder').pathfinder;
const { GoalBlock } = require('mineflayer-pathfinder').goals;

const config = require('./settings.json');
const express = require('express');

const app = express();

app.get('/', (req, res) => {
  res.send('Bot has arrived');
});

app.listen(5000, '0.0.0.0', () => {
  console.log('Server started on port 5000');
});

// Global error handlers to prevent crashes
process.on('uncaughtException', (error) => {
   console.error('\x1b[31m[CRITICAL] Uncaught Exception:', error.message, '\x1b[0m');
   console.log('[INFO] Bot will continue running...');
});

process.on('unhandledRejection', (reason, promise) => {
   console.error('\x1b[31m[CRITICAL] Unhandled Promise Rejection:', reason, '\x1b[0m');
   console.log('[INFO] Bot will continue running...');
});

function createBot() {
   console.log(`\x1b[36m[INFO] Attempting to connect to ${config.server.ip}:${config.server.port}\x1b[0m`);
   
   const botOptions = {
      username: config['bot-account']['username'],
      password: config['bot-account']['password'],
      auth: config['bot-account']['type'],
      host: config.server.ip,
      port: config.server.port,
   };
   
   // Only add version if it's specified and not false/null
   if (config.server.version && config.server.version !== false) {
      botOptions.version = config.server.version;
   }
   
   const bot = mineflayer.createBot(botOptions);

   bot.loadPlugin(pathfinder);
   
   let defaultMove;

   let pendingPromise = Promise.resolve();

   function sendRegister(password) {
      return new Promise((resolve, reject) => {
         bot.chat(`/register ${password} ${password}`);
         console.log(`[Auth] Sent /register command.`);

         bot.once('chat', (username, message) => {
            console.log(`[ChatLog] <${username}> ${message}`); // Log all chat messages

            // Check for various possible responses
            if (message.includes('successfully registered')) {
               console.log('[INFO] Registration confirmed.');
               resolve();
            } else if (message.includes('already registered')) {
               console.log('[INFO] Bot was already registered.');
               resolve(); // Resolve if already registered
            } else if (message.includes('Invalid command')) {
               reject(`Registration failed: Invalid command. Message: "${message}"`);
            } else {
               reject(`Registration failed: unexpected message "${message}".`);
            }
         });
      });
   }

   function sendLogin(password) {
      return new Promise((resolve, reject) => {
         bot.chat(`/login ${password}`);
         console.log(`[Auth] Sent /login command.`);

         bot.once('chat', (username, message) => {
            console.log(`[ChatLog] <${username}> ${message}`); // Log all chat messages

            if (message.includes('successfully logged in')) {
               console.log('[INFO] Login successful.');
               resolve();
            } else if (message.includes('Invalid password')) {
               reject(`Login failed: Invalid password. Message: "${message}"`);
            } else if (message.includes('not registered')) {
               reject(`Login failed: Not registered. Message: "${message}"`);
            } else {
               reject(`Login failed: unexpected message "${message}".`);
            }
         });
      });
   }

   bot.once('spawn', () => {
      console.log('\x1b[33m[AfkBot] Bot joined the server', '\x1b[0m');
      
      // Initialize pathfinder movements after spawn when bot.version is available
      const mcData = require('minecraft-data')(bot.version);
      defaultMove = new Movements(bot, mcData);
      bot.settings.colorsEnabled = false;

      if (config.utils['auto-auth'].enabled) {
         console.log('[INFO] Started auto-auth module');

         const password = config.utils['auto-auth'].password;

         pendingPromise = pendingPromise
            .then(() => sendRegister(password))
            .then(() => sendLogin(password))
            .catch(error => console.error('[ERROR]', error));
      }

      if (config.utils['chat-messages'].enabled) {
         console.log('[INFO] Started chat-messages module');
         const messages = config.utils['chat-messages']['messages'];

         if (config.utils['chat-messages'].repeat) {
            const delay = config.utils['chat-messages']['repeat-delay'];
            let i = 0;

            let msg_timer = setInterval(() => {
               bot.chat(`${messages[i]}`);

               if (i + 1 === messages.length) {
                  i = 0;
               } else {
                  i++;
               }
            }, delay * 1000);
         } else {
            messages.forEach((msg) => {
               bot.chat(msg);
            });
         }
      }

      const pos = config.position;

      if (config.position.enabled) {
         console.log(
            `\x1b[32m[Afk Bot] Starting to move to target location (${pos.x}, ${pos.y}, ${pos.z})\x1b[0m`
         );
         bot.pathfinder.setMovements(defaultMove);
         bot.pathfinder.setGoal(new GoalBlock(pos.x, pos.y, pos.z));
      }

      if (config.utils['anti-afk'].enabled) {
         console.log('[INFO] Started anti-afk cycling movement');
         
         // Cycle through movement directions to walk in a circle
         const directions = ['forward', 'right', 'back', 'left'];
         let currentDirection = 0;
         
         setInterval(() => {
            // Stop all movements first
            directions.forEach(dir => bot.setControlState(dir, false));
            
            // Set new direction
            bot.setControlState(directions[currentDirection], true);
            
            // Optional jump while moving
            if (config.utils['anti-afk'].jump) {
               bot.setControlState('jump', true);
            }
            
            // Optional sneak while moving
            if (config.utils['anti-afk'].sneak) {
               bot.setControlState('sneak', true);
            }
            
            // Move to next direction
            currentDirection = (currentDirection + 1) % directions.length;
         }, 2000); // Change direction every 2 seconds
      }
   });

   bot.on('goal_reached', () => {
      console.log(
         `\x1b[32m[AfkBot] Bot arrived at the target location. ${bot.entity.position}\x1b[0m`
      );
   });

   bot.on('death', () => {
      console.log(
         `\x1b[33m[AfkBot] Bot has died and was respawned at ${bot.entity.position}`,
         '\x1b[0m'
      );
   });

   if (config.utils['auto-reconnect']) {
      bot.on('end', (reason) => {
         console.log('\x1b[33m[AfkBot] Connection ended.', reason ? `Reason: ${reason}` : 'No reason provided.', 'Reconnecting in', config.utils['auto-reconnect-delay'] / 1000, 'seconds...\x1b[0m');
         setTimeout(() => {
            createBot();
         }, config.utils['auto-reconnect-delay']);
      });
   }

   bot.on('kicked', (reason) =>
      console.log(
         '\x1b[33m',
         `[AfkBot] Bot was kicked from the server. Reason: \n${reason}`,
         '\x1b[0m'
      )
   );

   bot.on('error', (err) => {
      console.log(`\x1b[31m[ERROR] ${err.message}`, '\x1b[0m');
      if (err.message.includes('ECONNREFUSED') || err.message.includes('ECONNRESET')) {
         console.log('\x1b[33m[INFO] Cannot connect to server. Please ensure the Minecraft server is running and accessible.\x1b[0m');
      }
   });
}

createBot();
